
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import {
    resolve,
    extname,
    relative,
    isAbsolute,
    sep,
    dirname
} from 'node:path';
import { fileURLToPath } from 'node:url';
import handler from './api/index.js';

// ==========================================
// SERVER CONFIGURATION
// ==========================================

const port = Number(process.env.PORT || 3000);

// Enable local demo mode
if (process.argv.includes('--demo')) {
    process.env.FINDIT_DEMO = '1';
    process.env.APP_ORIGIN = `http://localhost:${port}`;
}

// Locate the public folder
const root = resolve(
    dirname(fileURLToPath(import.meta.url)),
    'public'
);

// ==========================================
// CONTENT SECURITY POLICY
// ==========================================

const csp =
    "default-src 'self'; " +
    "script-src 'self'; " +
    "style-src 'self'; " +
    "img-src 'self' data: https://ielrzlrgvczbduskykft.supabase.co; " +
    "connect-src 'self' https://ielrzlrgvczbduskykft.supabase.co; " +
    "worker-src 'self'; " +
    "manifest-src 'self'; " +
    "object-src 'none'; " +
    "base-uri 'none'; " +
    "frame-ancestors 'none'; " +
    "form-action 'self'";

// ==========================================
// SUPPORTED FILE TYPES
// ==========================================

const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// ==========================================
// CREATE HTTP SERVER
// ==========================================

createServer(async (req, res) => {

    // Security headers
    res.setHeader(
        'Content-Security-Policy',
        csp
    );

    res.setHeader(
        'X-Content-Type-Options',
        'nosniff'
    );

    res.setHeader(
        'Referrer-Policy',
        'no-referrer'
    );

    try {
        const url = new URL(
            req.url,
            'http://localhost'
        );

        const pathname = url.pathname;

        // ==================================
        // API REQUESTS
        // ==================================

        // Authentication, validation,
        // ownership checks, idempotency,
        // and posting rate limits are
        // handled by api/index.js and
        // its database/demo functions.

        if (pathname === '/api/index') {
            return await handler(req, res);
        }

        // ==================================
        // STATIC FILE REQUESTS
        // ==================================

        const decodedPath =
            decodeURIComponent(pathname);

        // Load homepage when visiting root
        const requestedPath =
            decodedPath === '/'
                ? '/index.html'
                : decodedPath;

        const file = resolve(
            root,
            '.' + requestedPath
        );

        // ==================================
        // FILE PATH SECURITY
        // ==================================

        const relativePath = relative(
            root,
            file
        );

        if (
            relativePath === '..' ||
            relativePath.startsWith('..' + sep) ||
            isAbsolute(relativePath)
        ) {
            throw new Error('Invalid file path');
        }

        // ==================================
        // READ AND SERVE STATIC FILE
        // ==================================

        const data = await readFile(file);

        const extension =
            extname(file).toLowerCase();

        res.statusCode = 200;

        res.setHeader(
            'Content-Type',
            types[extension] ||
                'application/octet-stream'
        );

        res.setHeader(
            'Cache-Control',
            'no-cache'
        );

        res.end(data);

    } catch (error) {

        console.error(
            'Server request error:',
            error.message
        );

        if (!res.headersSent) {

            res.statusCode = 404;

            res.setHeader(
                'Content-Type',
                'text/plain; charset=utf-8'
            );

            res.end('Not found');

        } else if (!res.writableEnded) {

            res.destroy();

        }
    }

}).listen(port, () => {

    console.log(
        `FindIt: http://localhost:${port} (${
            process.env.FINDIT_DEMO === '1'
                ? 'local demo'
                : 'configured mode'
        })`
    );

});
