
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { demoVector, cosine } from '../lib/matching.mjs';

// ==========================================
// SEMANTIC MATCHING TEST
// ==========================================

test('concept vectors recognize paraphrases in demo mode', () => {

    assert.ok(
        cosine(
            demoVector('black foldable umbrella'),
            demoVector('dark compact rain umbrella')
        ) > 0.75
    );

    assert.equal(
        cosine(
            demoVector('black foldable umbrella'),
            demoVector('silver keys')
        ),
        0
    );

});

// ==========================================
// HTTP INTEGRATION TEST
// ==========================================

test(
    'HTTP demo: CSP, browse, semantic demo, login, validation, rate limit, ownership and idempotency',
    async t => {

        const port = 3219;
        const base = `http://localhost:${port}`;

        const supabaseOrigin =
            'https://ielrzlrgvczbduskykft.supabase.co';

        const p = spawn(
            process.execPath,
            ['server.mjs', '--demo'],
            {
                env: {
                    ...process.env,
                    PORT: String(port)
                },
                stdio: ['ignore', 'pipe', 'pipe']
            }
        );

        t.after(() => p.kill());

        await new Promise((resolve, reject) => {
            p.stdout.once('data', resolve);
            p.once('error', reject);
            p.once('exit', () => {
                reject(new Error('Server ended'));
            });
        });

        const url = (action, more = '') =>
            `${base}/api/index?action=${action}${more}`;

        // ==================================
        // LOGIN AND AUTHENTICATION
        // ==================================

        const login = async () => {

            const response = await fetch(
                url('login'),
                {
                    redirect: 'manual'
                }
            );

            const cookie =
                response.headers.get('set-cookie');

            assert.ok(cookie);

            return cookie.split(';')[0];

        };

        const c = await login();
        const other = await login();

        const session = await (
            await fetch(
                url('session'),
                {
                    headers: {
                        cookie: c
                    }
                }
            )
        ).json();

        const id = session.user.id;

        assert.ok(id);

        // ==================================
        // CONTENT SECURITY POLICY
        // ==================================

        const page = await fetch(base);

        const csp = page.headers.get(
            'content-security-policy'
        );

        assert.ok(csp);

        assert.match(
            csp,
            /script-src 'self'/
        );

        assert.ok(
            csp.includes(
                `connect-src 'self' ${supabaseOrigin};`
            )
        );

        assert.ok(
            csp.includes(
                `img-src 'self' data: ${supabaseOrigin};`
            )
        );

        assert.match(
            csp,
            /worker-src 'self'/
        );

        assert.match(
            csp,
            /object-src 'none'/
        );

        assert.match(
            csp,
            /frame-ancestors 'none'/
        );

        // ==================================
        // SERVICE WORKER SECURITY
        // ==================================

        const worker = await fetch(
            `${base}/sw.js`
        );

        assert.equal(worker.status, 200);

        const workerCsp = worker.headers.get(
            'content-security-policy'
        );

        assert.ok(workerCsp);

        assert.ok(
            workerCsp.includes(
                `connect-src 'self' ${supabaseOrigin};`
            )
        );

        // ==================================
        // BROWSE ITEMS
        // ==================================

        const initialList = await (
            await fetch(url('items'))
        ).json();

        assert.equal(
            initialList.items.length,
            6
        );

        // ==================================
        // SEMANTIC SEARCH
        // ==================================

        const search = await (
            await fetch(
                url(
                    'search',
                    '&q=black%20foldable%20umbrella'
                )
            )
        ).json();

        assert.equal(
            search.items[0].title,
            'Dark compact rain umbrella'
        );

        assert.equal(
            search.mode,
            'demo-vector'
        );

        // ==================================
        // TEST ITEM CONFIGURATION
        // ==================================

        const item = () => ({
            id: randomUUID(),
            owner_id: id,
            type: 'lost',
            title: 'Test item',
            category: 'Other',
            location: 'Lab',
            description: 'A test description',
            contact: 'Desk',
            consent: true
        });

        const send = (
            data,
            cookie = c,
            origin = base
        ) => fetch(
            url('items'),
            {
                method: 'POST',
                headers: {
                    origin,
                    cookie,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(data)
            }
        );

        // ==================================
        // AUTHENTICATION AND VALIDATION
        // ==================================

        assert.equal(
            (await send(item(), '')).status,
            401
        );

        assert.equal(
            (
                await send(
                    item(),
                    c,
                    'https://other.invalid'
                )
            ).status,
            403
        );

        assert.equal(
            (
                await send({
                    ...item(),
                    consent: false
                })
            ).status,
            400
        );

        // ==================================
        // IDEMPOTENCY
        // ==================================

        const first = item();

        assert.equal(
            (await send(first)).status,
            201
        );

        assert.equal(
            (await send(first)).status,
            200
        );

        // ==================================
        // HTTP 429 RATE LIMITING
        // ==================================

        for (let i = 0; i < 4; i++) {

            assert.equal(
                (await send(item())).status,
                201
            );

        }

        assert.equal(
            (await send(item())).status,
            429
        );

        // ==================================
        // OWNERSHIP AND DELETION
        // ==================================

        const del = cookie => fetch(
            url(
                'items',
                '&id=' + first.id
            ),
            {
                method: 'DELETE',
                headers: {
                    origin: base,
                    cookie
                }
            }
        );

        assert.equal(
            (await del(other)).status,
            404
        );

        assert.equal(
            (await del(c)).status,
            200
        );

        // Deletion must not reset the rate limit

        assert.equal(
            (await send(item())).status,
            429
        );

        // Duplicate requests remain idempotent

        assert.equal(
            (await send(first)).status,
            200
        );

        // ==================================
        // PRIVACY AND DATA VERIFICATION
        // ==================================

        const list = await (
            await fetch(url('items'))
        ).json();

        assert.ok(
            !list.items.some(
                x =>
                    'contact' in x ||
                    'owner_id' in x ||
                    x.id === first.id
            )
        );

    }
);
