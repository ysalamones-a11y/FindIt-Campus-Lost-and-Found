
// ==========================================
// FINDIT - TEXT MATCHING AND EMBEDDINGS
// Provider: Cloudflare Workers AI
// Model: @cf/baai/bge-base-en-v1.5
// Dimensions: 768
// ==========================================

const DIMENSIONS = 768;

const MODEL = '@cf/baai/bge-base-en-v1.5';

const groups = [
    'black dark ebony',
    'foldable folding compact collapsible portable',
    'umbrella parasol rainshade',
    'rain rainy waterproof',
    'bottle flask tumbler thermos',
    'blue navy azure',
    'id identification badge card',
    'wallet purse billfold',
    'phone cellphone smartphone mobile',
    'earbuds earphones headphones headset',
    'bag backpack rucksack',
    'keys key keychain',
    'silver gray grey',
    'red crimson maroon',
    'white ivory',
    'notebook journal pad',
    'charger adapter cable',
    'glasses spectacles eyewear',
    'green emerald',
    'pink rose',
    'yellow gold',
    'laptop computer',
    'calculator calc',
    'watch wristwatch'
];

// Related word aliases
const aliases = new Map(
    groups.flatMap((group, index) =>
        group.split(' ').map(word => [
            word,
            `concept${index}`
        ])
    )
);

const stop = new Set(
    'a an the is was in on at of to and with item found lost near my i it for from this that'.split(' ')
);

// ==========================================
// TEXT TOKENIZATION
// ==========================================

export function tokens(text) {
    return (
        String(text || '')
            .toLowerCase()
            .match(/[\p{L}\p{N}]+/gu) || []
    ).filter(word => !stop.has(word));
}

function normalizeWord(word) {
    return aliases.get(word) || word;
}

// ==========================================
// LOCAL DEMO VECTOR
// ==========================================

export function demoVector(text) {
    const vector = new Array(DIMENSIONS).fill(0);

    for (const word of tokens(text)) {
        const normalized = normalizeWord(word);

        let hash = 2166136261;

        for (const character of normalized) {
            hash = Math.imul(
                hash ^ character.charCodeAt(0),
                16777619
            );
        }

        vector[(hash >>> 0) % DIMENSIONS]++;
    }

    return vector;
}

// ==========================================
// COSINE SIMILARITY
// ==========================================

export function cosine(a, b) {
    if (
        !Array.isArray(a) ||
        !Array.isArray(b) ||
        a.length !== DIMENSIONS ||
        b.length !== DIMENSIONS
    ) {
        return 0;
    }

    let dot = 0;
    let x = 0;
    let y = 0;

    for (let i = 0; i < DIMENSIONS; i++) {
        dot += a[i] * b[i];
        x += a[i] ** 2;
        y += b[i] ** 2;
    }

    return x && y
        ? dot / Math.sqrt(x * y)
        : 0;
}

// ==========================================
// KEYWORD FALLBACK
// ==========================================

export function keywordRank(query, items) {
    const queryWords = new Set(
        tokens(query).map(normalizeWord)
    );

    if (!queryWords.size) return [];

    return items
        .map(item => {
            const titleWords = new Set(
                tokens(item.title).map(normalizeWord)
            );

            const descriptionWords = new Set(
                tokens(item.description).map(normalizeWord)
            );

            const categoryWords = new Set(
                tokens(item.category).map(normalizeWord)
            );

            let score = 0;

            for (const word of queryWords) {
                if (titleWords.has(word)) {
                    score += 3;
                } else if (descriptionWords.has(word)) {
                    score += 2;
                } else if (categoryWords.has(word)) {
                    score += 1;
                }
            }

            return {
                ...item,
                similarity: score / (queryWords.size * 3)
            };
        })
        .filter(item => item.similarity > 0)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 5);
}

// ==========================================
// CLOUDFLARE CIRCUIT BREAKER
// ==========================================

let failures = 0;
let openUntil = 0;

// ==========================================
// CLOUDFLARE WORKERS AI EMBEDDING
// ==========================================

export async function embed(text, demo = false) {

    // Local demonstration mode
    if (demo) {
        return demoVector(text);
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;

    // Check credentials
    if (!accountId || !apiToken) {
        console.error(
            'Cloudflare error: Missing account ID or API token.'
        );
        return null;
    }

    // Circuit breaker
    if (Date.now() < openUntil) {
        console.warn(
            'Cloudflare temporarily disabled after repeated failures.'
        );
        return null;
    }

    try {
        const url =
            `https://api.cloudflare.com/client/v4/accounts/` +
            `${accountId}/ai/run/${MODEL}`;

        const response = await fetch(url, {
            method: 'POST',

            headers: {
                'Authorization': `Bearer ${apiToken}`,
                'Content-Type': 'application/json'
            },

            body: JSON.stringify({
                text: [String(text)],
                pooling: 'mean'
            }),

            signal: AbortSignal.timeout(15000)
        });

        const result = await response.json();

        if (!response.ok || result.success === false) {
            const message =
                result.errors?.map(error => error.message).join('; ') ||
                `HTTP ${response.status}`;

            throw new Error(message);
        }

        // Cloudflare REST API response
        const vectorData =
            result.result?.data ?? result.data;

        const vector = Array.isArray(vectorData?.[0])
            ? vectorData[0]
            : null;

        // Validate embedding
        if (
            !vector ||
            vector.length !== DIMENSIONS ||
            !vector.every(Number.isFinite)
        ) {
            throw new Error(
                'Invalid Cloudflare embedding response. Expected 768 dimensions.'
            );
        }

        failures = 0;
        openUntil = 0;

        return vector;

    } catch (error) {

        console.error(
            'Cloudflare embedding failed:',
            error.message
        );

        failures++;

        if (failures >= 2) {
            openUntil = Date.now() + 60000;
            failures = 0;

            console.warn(
                'Cloudflare circuit breaker activated for 60 seconds.'
            );
        }

        return null;
    }
}

// ==========================================
// PREPARE ITEM INFORMATION
// ==========================================

export const embeddingText = item =>
    `${item.title}. ${item.category}. ${item.description}`;
