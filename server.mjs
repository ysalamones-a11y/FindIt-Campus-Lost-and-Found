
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

// Security headers
const csp =
    "default-src 'self'; " +
    "script-src 'self'; " +
    "style-src 'self'; " +
    "img-src 'self' data: https://ielrzlrgvczbduskykft.supabase.co; " +
    "connect-src 'self'; " +
    "worker-src 'self'; " +
    "manifest-src 'self'; " +
    "object-src 'none'; " +
    "base-uri 'none'; " +
    "frame-ancestors 'none'; " +
    "form-action 'self'";

// Supported file types
const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml'
};

// ======================================
// HTTP 429 RATE LIMITING CONFIGURATION
// ======================================

const rateLimitStore = new Map();

const RATE_LIMIT = 5;
const WINDOW_MS = 60 * 1000;

function applyRateLimit(req, res) {
    const clientIP = req.socket.remoteAddress || 'unknown';
    const now = Date.now();

    let record = rateLimitStore.get(clientIP);

    // Reset after the time window expires
    if (!record || now - record.startTime >= WINDOW_MS) {
        record = {
            count: 0,
            startTime: now
        };
    }

    // Reject requests exceeding the limit
    if (record.count >= RATE_LIMIT) {
        const retryAfter = Math.max(
            1,
            Math.ceil(
                (record.startTime + WINDOW_MS - now) / 1000
            )
        );

        res.statusCode = 429;
        res.setHeader(
            'Content-Type',
            'application/json; charset=utf-8'
        );
        res.setHeader('Retry-After', retryAfter);

        res.end(JSON.stringify({
            success: false,
            status: 429,
            message: 'Too many requests. Please try again later.'
        }));

        return true;
    }

    // Count allowed requests
    record.count++;
    rateLimitStore.set(clientIP, record);

    // Rate limit response headers
    res.setHeader('X-RateLimit-Limit', RATE_LIMIT);
    res.setHeader(
        'X-RateLimit-Remaining',
        RATE_LIMIT - record.count
    );

    return false;
}

// ======================================
// CREATE HTTP SERVER
// ======================================

createServer(async (req, res) => {

    // Security headers
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    try {
        const url = new URL(req.url, 'http://localhost');
        const pathname = url.pathname;

        // API requests with HTTP 429 rate limiting
        if (pathname === '/api/index') {

            if (applyRateLimit(req, res)) {
                return;
            }

            return await handler(req, res);
        }

        // Decode requested file path
        const decodedPath = decodeURIComponent(pathname);

        // Load homepage when visiting localhost:3000
        const requestedPath =
            decodedPath === '/' ? '/index.html' : decodedPath;

        const file = resolve(root, '.' + requestedPath);

        // Validate path on Windows, Linux and macOS
        const relativePath = relative(root, file);

        if (
            relativePath === '..' ||
            relativePath.startsWith('..' + sep) ||
            isAbsolute(relativePath)
        ) {
            throw new Error('Invalid file path');
        }

        // Read requested file
        const data = await readFile(file);

        res.statusCode = 200;
        res.setHeader(
            'Content-Type',
            types[extname(file)] || 'application/octet-stream'
        );
        res.setHeader('Cache-Control', 'no-cache');
        res.end(data);

    } catch (error) {
        console.error('Server request error:', error.message);

        if (!res.headersSent) {
            res.statusCode = 404;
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
