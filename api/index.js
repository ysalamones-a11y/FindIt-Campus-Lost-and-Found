
import { randomUUID, randomBytes, createHash } from 'node:crypto';

import {
    embed,
    embeddingText,
    keywordRank
} from '../lib/matching.mjs';

import {
    rows,
    demoInsert,
    demoSearch
} from '../lib/demo.mjs';

// ==========================================
// FINDIT CONFIGURATION
// ==========================================

const demo = () =>
    process.env.FINDIT_DEMO === '1' && !process.env.VERCEL;

const cloudflareConfigured = () =>
    Boolean(
        process.env.CLOUDFLARE_ACCOUNT_ID &&
        process.env.CLOUDFLARE_API_TOKEN
    );

const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const categories = [
    'Accessories',
    'Water bottles',
    'IDs & cards',
    'Electronics',
    'Bags',
    'Clothing',
    'Books',
    'Other'
];

const fail = (status, message) =>
    Object.assign(Error(message), { status });

const safe = i => ({
    id: i.id,
    type: i.type,
    title: i.title,
    category: i.category,
    location: i.location,
    description: i.description,
    created_at: i.created_at,
    ...(typeof i.similarity === 'number'
        ? { similarity: i.similarity }
        : {})
});

// ==========================================
// COOKIE AND RESPONSE HELPERS
// ==========================================

function cookie(req, name) {
    return (req.headers.cookie || '')
        .split(';')
        .map(s => s.trim())
        .find(s => s.startsWith(name + '='))
        ?.slice(name.length + 1) || '';
}

function putCookie(req, res, name, value, age) {
    const secure = origin(req).startsWith('https:')
        ? '; Secure'
        : '';

    const s =
        `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`;

    res.setHeader(
        'Set-Cookie',
        [...(res.getHeader('Set-Cookie') || []), s]
    );
}

function origin(req) {
    return process.env.APP_ORIGIN ||
        (demo() ? 'http://localhost:3000' : '');
}

function redirect(res, url) {
    res.statusCode = 302;
    res.setHeader('Location', url);
    res.end();
}

function json(res, status, data) {
    res.statusCode = status;
    res.setHeader(
        'Content-Type',
        'application/json; charset=utf-8'
    );
    res.end(JSON.stringify(data));
}

// ==========================================
// REQUEST BODY
// ==========================================

async function body(req) {
    if (req.body !== undefined) {
        const raw = typeof req.body === 'string'
            ? req.body
            : JSON.stringify(req.body);

        if (Buffer.byteLength(raw) > 12000) {
            throw fail(413, 'Request too large');
        }

        try {
            return JSON.parse(raw);
        } catch {
            throw fail(400, 'Invalid JSON');
        }
    }

    let chunks = '';
    let size = 0;

    for await (const chunk of req) {
        size += chunk.length;

        if (size > 12000) {
            throw fail(413, 'Request too large');
        }

        chunks += chunk;
    }

    try {
        return JSON.parse(chunks || '{}');
    } catch {
        throw fail(400, 'Invalid JSON');
    }
}

// ==========================================
// SUPABASE CONNECTION
// ==========================================

async function remote(
    path,
    {
        method = 'GET',
        data,
        key = process.env.SUPABASE_SERVICE_ROLE_KEY,
        token = key
    } = {}
) {
    const r = await fetch(
        `${process.env.SUPABASE_URL}${path}`,
        {
            method,

            headers: {
                apikey: key,
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },

            ...(data === undefined
                ? {}
                : { body: JSON.stringify(data) }),

            signal: AbortSignal.timeout(8000)
        }
    );

    const t = await r.text();

    let result;

    try {
        result = t ? JSON.parse(t) : null;
    } catch {
        result = null;
    }

    if (!r.ok) {
        throw fail(
            r.status === 401 || r.status === 403
                ? 401
                : 502,
            'Backend request failed.'
        );
    }

    return result;
}

function auth(path, method = 'GET', data, token) {
    return remote('/auth/v1' + path, {
        method,
        data,
        key: process.env.SUPABASE_ANON_KEY,
        token: token || process.env.SUPABASE_ANON_KEY
    });
}

// ==========================================
// AUTHENTICATION
// ==========================================

function sessionCookies(req, res, s) {
    putCookie(req, res, 'fi_access', s.access_token, s.expires_in || 3600);
    putCookie(req, res, 'fi_refresh', s.refresh_token, 604800);
}

const profile = u => ({
    id: u.id,
    name: u.user_metadata?.full_name || 'Campus member'
});

async function user(req, res) {
    if (demo()) {
        const id = cookie(req, 'fi_demo');

        return uuid.test(id)
            ? { id, name: 'Demo student' }
            : null;
    }

    const token = cookie(req, 'fi_access');

    if (token) {
        try {
            return profile(
                await auth('/user', 'GET', undefined, token)
            );
        } catch (e) {
            if (e.status !== 401) throw e;
        }
    }

    const refresh = cookie(req, 'fi_refresh');

    if (refresh) {
        try {
            const s = await auth(
                '/token?grant_type=refresh_token',
                'POST',
                { refresh_token: refresh }
            );

            sessionCookies(req, res, s);

            return profile(s.user);
        } catch (e) {
            if (e.status !== 401 && e.status !== 502) {
                throw e;
            }
        }
    }

    return null;
}

async function requireUser(req, res) {
    const u = await user(req, res);

    if (!u) {
        throw fail(401, 'Sign in before continuing.');
    }

    return u;
}

// ==========================================
// DATABASE HELPERS
// ==========================================

const fields =
    'id,type,title,category,location,description,created_at';

const db = (path, opts) =>
    remote('/rest/v1/' + path, opts);

async function list() {
    return demo()
        ? rows
        : await db(
            `items?select=${fields}&order=created_at.desc&limit=200`
        );
}

// ==========================================
// ITEM VALIDATION
// ==========================================

function validate(b, u) {
    if (
        !b ||
        typeof b !== 'object' ||
        !uuid.test(b.id) ||
        b.owner_id !== u.id
    ) {
        throw fail(400, 'Invalid post or account mismatch.');
    }

    const item = {
        id: b.id,
        owner_id: u.id
    };

    for (const [k, max] of Object.entries({
        title: 100,
        description: 700,
        location: 120,
        contact: 120
    })) {
        if (
            typeof b[k] !== 'string' ||
            !b[k].trim() ||
            b[k].trim().length > max
        ) {
            throw fail(400, `Invalid ${k}.`);
        }

        item[k] = b[k].trim();
    }

    if (
        !['lost', 'found'].includes(b.type) ||
        !categories.includes(b.category) ||
        b.consent !== true
    ) {
        throw fail(
            400,
            'Choose a type/category and consent to sharing contact details.'
        );
    }

    return {
        ...item,
        type: b.type,
        category: b.category
    };
}

// ==========================================
// CLOUDFLARE EMBEDDING HELPER
// ==========================================

async function generateEmbedding(text) {
    if (!cloudflareConfigured()) {
        console.warn(
            'Cloudflare is not configured. Using keyword search.'
        );

        return null;
    }

    try {
        const vector = await embed(text, false);

        if (
            !Array.isArray(vector) ||
            vector.length !== 768 ||
            !vector.every(Number.isFinite)
        ) {
            console.warn(
                'Cloudflare did not return a valid 768-dimensional embedding.'
            );

            return null;
        }

        return vector;

    } catch (error) {
        console.error(
            'Embedding generation failed:',
            error.message
        );

        return null;
    }
}

// ==========================================
// MAIN API HANDLER
// ==========================================

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    try {

        // Check Supabase configuration
        if (
            !demo() &&
            (
                !process.env.SUPABASE_URL ||
                !process.env.SUPABASE_ANON_KEY ||
                !process.env.SUPABASE_SERVICE_ROLE_KEY ||
                !origin(req)
            )
        ) {
            throw fail(
                503,
                'Configure the server environment first.'
            );
        }

        const url = new URL(req.url, 'http://localhost');

        const action =
            url.searchParams.get('action') || 'items';

        const method = req.method;

        if (!['GET', 'POST', 'DELETE'].includes(method)) {
            throw fail(405, 'Method not allowed.');
        }

        if (
            method !== 'GET' &&
            req.headers.origin !== origin(req)
        ) {
            throw fail(403, 'Origin not allowed.');
        }

        // ==================================
        // SESSION
        // ==================================

        if (action === 'session' && method === 'GET') {
            return json(res, 200, {
                user: await user(req, res),
                demo: demo()
            });
        }

        // ==================================
        // GOOGLE LOGIN
        // ==================================

        if (action === 'login' && method === 'GET') {
            if (demo()) {
                putCookie(
                    req,
                    res,
                    'fi_demo',
                    cookie(req, 'fi_demo') || randomUUID(),
                    604800
                );

                return redirect(res, '/');
            }

            const verifier = randomBytes(48).toString('base64url');

            const challenge = createHash('sha256')
                .update(verifier)
                .digest('base64url');

            putCookie(req, res, 'fi_pkce', verifier, 600);

            const q = new URLSearchParams({
                provider: 'google',
                redirect_to:
                    origin(req) + '/api/index?action=callback',
                code_challenge: challenge,
                code_challenge_method: 's256'
            });

            return redirect(
                res,
                `${process.env.SUPABASE_URL}/auth/v1/authorize?${q}`
            );
        }

        // ==================================
        // GOOGLE CALLBACK
        // ==================================

        if (
            action === 'callback' &&
            method === 'GET' &&
            !demo()
        ) {
            const code = url.searchParams.get('code');
            const verifier = cookie(req, 'fi_pkce');

            if (!code || !verifier) {
                return redirect(res, '/?auth=failed');
            }

            try {
                const s = await auth(
                    '/token?grant_type=pkce',
                    'POST',
                    {
                        auth_code: code,
                        code_verifier: verifier
                    }
                );

                sessionCookies(req, res, s);
                putCookie(req, res, 'fi_pkce', '', 0);

                return redirect(res, '/');

            } catch {
                return redirect(res, '/?auth=failed');
            }
        }

        // ==================================
        // LOGOUT
        // ==================================

        if (action === 'logout' && method === 'POST') {
            if (!demo() && cookie(req, 'fi_access')) {
                try {
                    await auth(
                        '/logout?scope=local',
                        'POST',
                        undefined,
                        cookie(req, 'fi_access')
                    );
                } catch {
                    // Continue clearing local session cookies.
                }
            }

            for (const name of [
                'fi_demo',
                'fi_access',
                'fi_refresh',
                'fi_pkce'
            ]) {
                putCookie(req, res, name, '', 0);
            }

            return json(res, 200, { ok: true });
        }

        // ==================================
        // GET ALL ITEMS
        // ==================================

        if (action === 'items' && method === 'GET') {
            return json(res, 200, {
                items: (await list()).map(safe)
            });
        }

        // ==================================
        // GET MY POSTS
        // ==================================

        if (action === 'mine' && method === 'GET') {
            const u = await requireUser(req, res);

            const items = demo()
                ? rows.filter(i => i.owner_id === u.id)
                : await db(
                    `items?select=id&owner_id=eq.${u.id}`
                );

            return json(res, 200, {
                ids: items.map(i => i.id)
            });
        }

        // ==================================
        // VIEW ITEM CONTACT
        // ==================================

        if (action === 'contact' && method === 'GET') {
            await requireUser(req, res);

            const id = url.searchParams.get('id');

            if (!uuid.test(id || '')) {
                throw fail(400, 'Invalid ID.');
            }

            const i = demo()
                ? rows.find(i => i.id === id)
                : (
                    await db(
                        `items?select=contact&id=eq.${id}`
                    )
                )[0];

            if (!i) {
                throw fail(404, 'Post not found.');
            }

            return json(res, 200, {
                contact: i.contact
            });
        }

        // ==================================
        // AI SIMILAR ITEM SEARCH
        // CLOUDFLARE + SUPABASE
        // ==================================

        if (action === 'search' && method === 'GET') {

            const q = (
                url.searchParams.get('q') || ''
            ).trim();

            const type =
                url.searchParams.get('type') || 'all';

            if (
                !q ||
                q.length > 200 ||
                !['all', 'lost', 'found'].includes(type)
            ) {
                throw fail(400, 'Invalid search.');
            }

            let found = [];
            let mode = 'keyword';

            // DEMO VECTOR SEARCH
            if (demo()) {

                const vector = await embed(q, true);

                if (vector) {
                    found = demoSearch(
                        vector,
                        rows.filter(
                            item =>
                                type === 'all' ||
                                item.type === type
                        )
                    );

                    if (found.length) {
                        mode = 'demo-vector';
                    }
                }

            } else {

                // CLOUDFLARE SEMANTIC SEARCH
                const vector = await generateEmbedding(q);

                if (vector) {
                    try {
                        found = await db(
                            'rpc/match_items',
                            {
                                method: 'POST',

                                data: {
                                    query_embedding: vector,
                                    filter_type: type
                                }
                            }
                        );

                        if (found.length) {
                            mode = 'semantic';
                        }

                    } catch (error) {
                        console.error(
                            'Supabase semantic search failed:',
                            error.message
                        );

                        found = [];
                    }
                }
            }

            // KEYWORD FALLBACK
            if (!found.length) {
                const items = await list();

                found = keywordRank(
                    q,
                    items.filter(
                        item =>
                            type === 'all' ||
                            item.type === type
                    )
                );

                mode = 'keyword';
            }

            return json(res, 200, {
                items: found.map(safe),
                mode
            });
        }

        // ==================================
        // CREATE LOST OR FOUND ITEM
        // ==================================

        if (action === 'items' && method === 'POST') {

            const u = await requireUser(req, res);

            const item = validate(await body(req), u);

            let result;

            if (demo()) {

                item.embedding = await embed(
                    embeddingText(item),
                    true
                );

                result = demoInsert(item);

            } else {

                // SAVE ITEM FIRST
                result = await db(
                    'rpc/create_item',
                    {
                        method: 'POST',

                        data: {
                            p_id: item.id,
                            p_owner: item.owner_id,
                            p_type: item.type,
                            p_title: item.title,
                            p_category: item.category,
                            p_location: item.location,
                            p_description: item.description,
                            p_contact: item.contact
                        }
                    }
                );

                // GENERATE CLOUDFLARE EMBEDDING
                // AND UPDATE THE SAVED DATABASE ITEM

                if (
                    result === 'created' &&
                    cloudflareConfigured()
                ) {
                    const vector = await generateEmbedding(
                        embeddingText(item)
                    );

                    if (vector) {
                        try {
                            await db(
                                `items?id=eq.${item.id}&owner_id=eq.${u.id}`,
                                {
                                    method: 'PATCH',

                                    data: {
                                        embedding: vector
                                    }
                                }
                            );

                        } catch (error) {
                            console.error(
                                'Failed to save item embedding:',
                                error.message
                            );
                        }
                    }
                }
            }

            if (result === 'limited') {
                res.setHeader('Retry-After', '60');

                throw fail(
                    429,
                    'Too many posts. Try again in one minute.'
                );
            }

            if (result === 'conflict') {
                throw fail(409, 'Post ID conflict.');
            }

            if (!['created', 'duplicate'].includes(result)) {
                throw fail(
                    502,
                    'Unexpected database result.'
                );
            }

            return json(
                res,
                result === 'created' ? 201 : 200,
                {
                    id: item.id,
                    status: result
                }
            );
        }

        // ==================================
        // DELETE ITEM
        // ==================================

        if (action === 'items' && method === 'DELETE') {

            const u = await requireUser(req, res);

            const id = url.searchParams.get('id');

            if (!uuid.test(id || '')) {
                throw fail(400, 'Invalid ID.');
            }

            if (demo()) {

                const i = rows.findIndex(
                    item =>
                        item.id === id &&
                        item.owner_id === u.id
                );

                if (i < 0) {
                    throw fail(
                        404,
                        'Your post was not found.'
                    );
                }

                rows.splice(i, 1);

            } else {

                const result = await db(
                    'rpc/delete_item',
                    {
                        method: 'POST',

                        data: {
                            p_id: id,
                            p_owner: u.id
                        }
                    }
                );

                if (!result) {
                    throw fail(
                        404,
                        'Your post was not found.'
                    );
                }
            }

            return json(res, 200, {
                ok: true
            });
        }

        // ==================================
        // UNKNOWN ENDPOINT
        // ==================================

        throw fail(404, 'Endpoint not found.');

    } catch (e) {

        if (!e.status) {
            console.error(e.message);
        }

        return json(
            res,
            e.status || 500,
            {
                error: e.status
                    ? e.message
                    : 'Unexpected server error.'
            }
        );
    }
}
