
import {
    randomUUID,
    randomBytes,
    createHash
} from 'node:crypto';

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
// CONFIGURATION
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
    image_url: i.image_url || null,
    status: i.status || 'active',
    returned_at: i.returned_at || null,
    created_at: i.created_at,
    ...(typeof i.similarity === 'number'
        ? { similarity: i.similarity }
        : {})
});

// ==========================================
// COOKIE AND RESPONSE HELPERS
// ==========================================


function cookie(req, name) {
    const cookies = (req.headers.cookie || '')
        .split(';');

    const entry = cookies
        .map(s => s.trim())
        .find(s => s.startsWith(name + '='));

    if (!entry) return '';

    const value = entry.slice(name.length + 1);

    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}
function putCookie(req, res, name, value, age) {
    const secure =
        origin(req).startsWith('https:') ||
        req.headers['x-forwarded-proto'] === 'https';

    const cookieValue =
        `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}` +
        (secure ? '; Secure' : '');

    const existing = res.getHeader('Set-Cookie');

    const cookies = existing
        ? (Array.isArray(existing) ? existing : [existing])
        : [];

    res.setHeader('Set-Cookie', [
        ...cookies,
        cookieValue
    ]);
}

function origin(req) {
    const isVercel = Boolean(process.env.VERCEL);

    const isLocalhost = hostname =>
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === '::1';

    // Check configured application URL.
    const configured = process.env.APP_ORIGIN?.trim();

    if (configured) {
        try {
            const parsed = new URL(configured);

            if (
                ['http:', 'https:'].includes(parsed.protocol) &&
                !(isVercel && isLocalhost(parsed.hostname))
            ) {
                return parsed.origin;
            }
        } catch {
            console.warn('Invalid APP_ORIGIN configuration.');
        }
    }

    // Determine deployed Vercel URL.
    if (isVercel) {
        const host =
            req.headers['x-forwarded-host'] ||
            req.headers.host ||
            process.env.VERCEL_URL;

        if (host) {
            try {
                const parsed = new URL(`https://${host}`);
                return parsed.origin;
            } catch {
                console.error('Invalid Vercel hostname.');
            }
        }

        return '';
    }

    // Local development only.
    return 'http://localhost:3000';
}

    // Automatically determine the deployed Vercel URL.
if (isVercel) {
    const host =
        req.headers['x-forwarded-host'] ||
        req.headers.host ||
        process.env.VERCEL_URL;

    if (host) {
        try {
            const parsed = new URL(`https://${host}`);
            return parsed.origin;
        } catch {
            console.error('Invalid Vercel hostname.');
        }
    }
}
        return '';
    }

    // Local development only.
    return 'http://localhost:3000';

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

        if (Buffer.byteLength(raw) > 3.2 * 1024 * 1024) {
            throw fail(413, 'Request too large.');
        }

        try {
            return JSON.parse(raw);
        } catch {
            throw fail(400, 'Invalid JSON.');
        }
    }

    let chunks = [];
    let size = 0;

    for await (const chunk of req) {
        size += chunk.length;

        if (size > 3.2 * 1024 * 1024) {
            throw fail(413, 'Request too large.');
        }

        chunks.push(chunk);
    }

    try {
        return JSON.parse(
            Buffer.concat(chunks).toString('utf8') || '{}'
        );
    } catch {
        throw fail(400, 'Invalid JSON.');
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
            signal: AbortSignal.timeout(15000)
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
        console.error('Supabase request failed:', r.status, t);

        throw fail(
            r.status === 401 || r.status === 403 ? 401 : 502,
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
// IMAGE UPLOAD
// SUPABASE STORAGE
// ==========================================

async function uploadItemImage(
    base64,
    mimeType,
    ownerId,
    itemId
) {
    const allowed = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp'
    };

    if (!allowed[mimeType]) {
        throw fail(
            400,
            'Only JPG, PNG and WEBP images are allowed.'
        );
    }

    if (typeof base64 !== 'string' || !base64) {
        throw fail(400, 'Invalid image data.');
    }

    const cleanBase64 = base64.replace(
        /^data:image\/(jpeg|png|webp);base64,/i,
        ''
    );

    if (
        !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanBase64) ||
        cleanBase64.length % 4 !== 0
    ) {
        throw fail(400, 'Invalid image encoding.');
    }

    const buffer = Buffer.from(cleanBase64, 'base64');

    if (
        !buffer.length ||
        buffer.length > 2 * 1024 * 1024 ||
        buffer.toString('base64') !== cleanBase64
    ) {
        throw fail(
            400,
            'Image must be valid and no larger than 2 MB.'
        );
    }

    if (
        !process.env.SUPABASE_URL ||
        !process.env.SUPABASE_SERVICE_ROLE_KEY
    ) {
        throw fail(503, 'Image storage is not configured.');
    }

    // Check actual file signature.
    const signatures = {
        'image/jpeg': buffer.subarray(0, 3).equals(
            Buffer.from([0xff, 0xd8, 0xff])
        ),
        'image/png': buffer.subarray(0, 8).equals(
            Buffer.from([
                0x89, 0x50, 0x4e, 0x47,
                0x0d, 0x0a, 0x1a, 0x0a
            ])
        ),
        'image/webp':
            buffer.subarray(0, 4).toString() === 'RIFF' &&
            buffer.subarray(8, 12).toString() === 'WEBP'
    };

    if (!signatures[mimeType]) {
        throw fail(400, 'Image content does not match its file type.');
    }

    const path =
        `${ownerId}/${itemId}.${allowed[mimeType]}`;

    const response = await fetch(
        `${process.env.SUPABASE_URL}/storage/v1/object/item-images/${path}`,
        {
            method: 'POST',
            headers: {
                apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
                Authorization:
                    `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
                'Content-Type': mimeType,
                'x-upsert': 'false'
            },
            body: buffer,
            signal: AbortSignal.timeout(15000)
        }
    );

    if (!response.ok) {
        console.error(
            'Image upload failed:',
            response.status,
            await response.text()
        );

        throw fail(502, 'Unable to upload item image.');
    }

    return {
        path,
        url:
            `${process.env.SUPABASE_URL}/storage/v1/object/public/item-images/${path}`
    };
}

// Delete an uploaded image if item creation fails.
async function deleteItemImage(path) {
    if (!path) return;

    try {
        await fetch(
            `${process.env.SUPABASE_URL}/storage/v1/object/item-images`,
            {
                method: 'DELETE',
                headers: {
                    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
                    Authorization:
                        `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ prefixes: [path] })
            }
        );
    } catch (error) {
        console.error('Image cleanup failed:', error.message);
    }
}

// ==========================================
// AUTHENTICATION
// ==========================================

function sessionCookies(req, res, s) {
    putCookie(
        req,
        res,
        'fi_access',
        s.access_token,
        s.expires_in || 3600
    );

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
    'id,type,title,category,location,description,image_url,status,returned_at,created_at';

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
        !uuid.test(b.id || '') ||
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

    if (b.image_base64) {
        item.image_base64 = b.image_base64;
        item.image_type = b.image_type;
    }

    return {
        ...item,
        type: b.type,
        category: b.category
    };
}

// ==========================================
// CLOUDFLARE EMBEDDING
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

        if (!['GET', 'POST', 'DELETE', 'PATCH'].includes(method)) {
            throw fail(405, 'Method not allowed.');
        }

        if (
            method !== 'GET' &&
            req.headers.origin !== origin(req)
        ) {
            throw fail(403, 'Origin not allowed.');
        }

        // SESSION
        if (action === 'session' && method === 'GET') {
            return json(res, 200, {
                user: await user(req, res),
                demo: demo()
            });
        }

        // GOOGLE LOGIN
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

            const verifier =
                randomBytes(48).toString('base64url');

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

        // GOOGLE CALLBACK
        
if (
    action === 'callback' &&
    method === 'GET' &&
    !demo()
) {
    const code = url.searchParams.get('code');
    const oauthError = url.searchParams.get('error');
    const verifier = cookie(req, 'fi_pkce');

    // Check for Google OAuth errors
    if (oauthError) {
        console.error(
            '[OAuth Callback] Provider error:',
            oauthError
        );

        return redirect(res, '/?auth=failed');
    }

    // Check authorization code
    if (!code) {
        console.error(
            '[OAuth Callback] Missing authorization code.'
        );

        return redirect(res, '/?auth=failed');
    }

    // Check PKCE verifier
    if (!verifier) {
        console.error(
            '[OAuth Callback] Missing fi_pkce cookie.'
        );

        return redirect(res, '/?auth=failed');
    }

    try {
        console.log(
            '[OAuth Callback] Authorization code received.'
        );

        console.log(
            '[OAuth Callback] PKCE verifier received.'
        );

        const s = await auth(
            '/token?grant_type=pkce',
            'POST',
            {
                auth_code: code,
                code_verifier: verifier
            }
        );

        if (!s || !s.access_token || !s.refresh_token) {
            console.error(
                '[OAuth Callback] Invalid Supabase token response.'
            );

            return redirect(res, '/?auth=failed');
        }

        sessionCookies(req, res, s);

        putCookie(req, res, 'fi_pkce', '', 0);

        console.log(
            '[OAuth Callback] Authentication successful.'
        );

        return redirect(res, '/');

    } catch (err) {
        console.error(
            '[OAuth Callback] Token exchange failed:',
            err?.message || 'Unknown error'
        );

        return redirect(res, '/?auth=failed');
    }
}


        // LOGOUT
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
                    // Continue clearing local session.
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

        // GET ITEMS
        if (action === 'items' && method === 'GET') {
            return json(res, 200, {
                items: (await list()).map(safe)
            });
        }

        // GET MY POSTS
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

        // VIEW CONTACT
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

        // AI SEARCH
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
                            'Semantic search failed:',
                            error.message
                        );
                    }
                }
            }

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

            // Fetch complete records for semantic results,
            // including image and returned status fields.
            if (!demo() && mode === 'semantic' && found.length) {
                const ids = found.map(i => i.id);

                const complete = await db(
                    `items?select=${fields}&id=in.(${ids.join(',')})`
                );

                const byId = new Map(
                    complete.map(i => [i.id, i])
                );

                found = found.map(i => ({
                    ...(byId.get(i.id) || i),
                    similarity: i.similarity
                }));
            }

            return json(res, 200, {
                items: found.map(safe),
                mode
            });
        }

        // CREATE ITEM
        if (action === 'items' && method === 'POST') {
            const u = await requireUser(req, res);
            const payload = await body(req);
            const item = validate(payload, u);

            let result;
            let uploaded = null;

            if (demo()) {
                if (item.image_base64) {
                    const clean = item.image_base64.replace(
                        /^data:image\/(jpeg|png|webp);base64,/i,
                        ''
                    );

                    const buffer = Buffer.from(clean, 'base64');

                    if (
                        buffer.length > 2 * 1024 * 1024 ||
                        !buffer.length
                    ) {
                        throw fail(400, 'Invalid image size.');
                    }

                    item.image_url =
                        `data:${item.image_type};base64,${clean}`;
                }

                item.status = 'active';
                item.returned_at = null;

                item.embedding = await embed(
                    embeddingText(item),
                    true
                );

                result = demoInsert(item);

            } else {
                if (item.image_base64) {
                    uploaded = await uploadItemImage(
                        item.image_base64,
                        item.image_type,
                        u.id,
                        item.id
                    );
                }

                try {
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

                    if (result === 'created') {
                        const updates = {
                            status: 'active'
                        };

                        if (uploaded) {
                            updates.image_url = uploaded.url;
                        }

                        const vector = await generateEmbedding(
                            embeddingText(item)
                        );

                        if (vector) {
                            updates.embedding = vector;
                        }

                        await db(
                            `items?id=eq.${item.id}&owner_id=eq.${u.id}`,
                            {
                                method: 'PATCH',
                                data: updates
                            }
                        );
                    }
                } catch (error) {
                    if (uploaded) {
                        await deleteItemImage(uploaded.path);
                    }

                    throw error;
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
                throw fail(502, 'Unexpected database result.');
            }

            delete item.image_base64;
            delete item.image_type;

            return json(
                res,
                result === 'created' ? 201 : 200,
                {
                    id: item.id,
                    status: result,
                    image_url: uploaded?.url || item.image_url || null
                }
            );
        }

        // MARK ITEM AS RETURNED
        if (action === 'items' && method === 'PATCH') {
            const u = await requireUser(req, res);
            const b = await body(req);

            if (
                !b ||
                !uuid.test(b.id || '') ||
                b.status !== 'returned'
            ) {
                throw fail(400, 'Invalid item status update.');
            }

            const returnedAt = new Date().toISOString();

            if (demo()) {
                const item = rows.find(
                    i =>
                        i.id === b.id &&
                        i.owner_id === u.id
                );

                if (!item) {
                    throw fail(404, 'Your post was not found.');
                }

                item.status = 'returned';
                item.returned_at = returnedAt;

            } else {
                const check = await db(
                    `items?select=id,status&id=eq.${b.id}&owner_id=eq.${u.id}`
                );

                if (!check.length) {
                    throw fail(404, 'Your post was not found.');
                }

                if (check[0].status === 'returned') {
                    return json(res, 200, {
                        ok: true,
                        status: 'returned'
                    });
                }

                await db(
                    `items?id=eq.${b.id}&owner_id=eq.${u.id}`,
                    {
                        method: 'PATCH',
                        data: {
                            status: 'returned',
                            returned_at: returnedAt
                        }
                    }
                );
            }

            return json(res, 200, {
                ok: true,
                status: 'returned'
            });
        }

        // DELETE ITEM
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
                    throw fail(404, 'Your post was not found.');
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
                    throw fail(404, 'Your post was not found.');
                }
            }

            return json(res, 200, {
                ok: true
            });
        }

        throw fail(404, 'Endpoint not found.');

    } catch (e) {
        if (!e.status) {
            console.error('FindIt API error:', e);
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
