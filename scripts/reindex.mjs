// Run with: node --env-file=.env scripts/reindex.mjs
import {embed,embeddingText} from '../lib/matching.mjs';
const {SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:k,GEMINI_API_KEY}=process.env;
if(!SUPABASE_URL||!k||!GEMINI_API_KEY)throw Error('Set database and Gemini credentials first.');
const headers={apikey:k,Authorization:`Bearer ${k}`,'Content-Type':'application/json'};
let total=0;while(true){const r=await fetch(`${SUPABASE_URL}/rest/v1/items?select=id,title,category,description&embedding=is.null&limit=20`,{headers});if(!r.ok)throw Error('Could not fetch missing embeddings');const items=await r.json();if(!items.length)break;for(const item of items){const v=await embed(embeddingText(item));if(!v)throw Error('Embedding unavailable; retry later.');const res=await fetch(`${SUPABASE_URL}/rest/v1/items?id=eq.${item.id}`,{method:'PATCH',headers,body:JSON.stringify({embedding:v})});if(!res.ok)throw Error('Could not save embedding');console.log(`Indexed ${++total}`);}}console.log('Done.');
