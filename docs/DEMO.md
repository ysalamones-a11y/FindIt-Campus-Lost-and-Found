# FindIt — Demo and acceptance checklist

Use Chrome or Edge, with the configured app deployed over HTTPS, or localhost for development. For the real project demonstration, do not use mock sign-in or concept vectors. Before testing, create fictional posts while signed in with Google. Do not use real student ID numbers, names, personal emails or phone numbers.

## Suggested seed posts

| Type | Title | Category | Location | Description |
|---|---|---|---|---|
| Found | Dark compact rain umbrella | Accessories | Library lobby | Dark collapsible umbrella with a curved handle. |
| Lost | Blue insulated tumbler | Water bottles | Science building | Navy flask with a silver lid. |
| Found | Student ID card | IDs & cards | Main gate | Identification card turned in to campus guard. |
| Lost | Black wireless earbuds | Electronics | Computer lab | Small black earphones in charging case. |
| Found | Green backpack | Bags | Cafeteria | Green canvas bag with two front pockets. |

Use fictional contact text such as `Campus lost-and-found desk` and accept consent. Wait at least 60 seconds after five posts before further posting.

## Demonstration order (from project brief)

| Step | Action | Expected result | Actual / evidence |
|---|---|---|---|
| 1 (~30s) | Open deployed URL; use browser install button or app menu | Standalone FindIt app with icon | [ ] |
| 2 (~1min) | Search `black foldable umbrella` | AI semantic matching label, up to 5 items ordered by score; umbrella appears near top | [ ] |
| 3 (~1min) | After service worker is active, open DevTools Network → Offline, refresh | Previously loaded public item list still displays | [ ] |
| 4 (~1min) | Stay signed in; Post an item offline, then return Online | Queue count appears then disappears; newly submitted item appears in Browse | [ ] |
| 5 (~1min) | Trigger limiter, inspect CSP and delete your post | Sixth accepted attempt within 60 sec returns HTTP 429; CSP response header and own-post delete shown | [ ] |
| 6 | Show architecture and a trade-off | Explain module boundaries, cache/queue, API, vector database, auth | [ ] |
| 7 | Explain technologies and contributions | Identify M4/M5/M6/M7 and both members' actual work | [ ] |

### Rate limiter demonstration

Wait 60 seconds since the last write. On the real deployed app while signed in, open Chrome DevTools Console and paste this test snippet (creates six **fictional** reports on your own account; delete them afterward):

```js
const {user} = await fetch('/api/index?action=session').then(r => r.json());
for (let i = 0; i < 6; i++) {
  const r = await fetch('/api/index?action=items', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:crypto.randomUUID(),owner_id:user.id,
      type:'found',title:`Rate limit demo ${i+1}`,category:'Other',
      location:'Demo location',description:'Fictional test post',
      contact:'Campus desk',consent:true})
  });
  console.log(i+1,r.status);
}
```

Expected: five 201 responses followed by 429 if all are within 60 seconds. If AI latency causes the sequence to run too slowly, send concurrent requests with `Promise.all` or test on demo mode to isolate rate limiting. Refresh Browse and delete the test posts. In DevTools Network select the main document and inspect Response Headers for `content-security-policy` (`script-src 'self'`). Sign in as another test user and verify you cannot delete someone else's posts. Confirm the item list API does not include `contact` or `owner_id`.

### Additional validation

- Visit offline only after a successful online load and service worker activation; DevTools Application → Service Workers should show an active worker. Leave “Bypass for network” unchecked. Check Cache Storage and IndexedDB.
- Test an offline post while the app is open. To test actual Background Sync, use Chrome's service worker sync controls or close the app while queued and reconnect. Browser support and retry scheduling vary; don't claim a background-sync pass unless observed independently from the foreground reconnect fallback.
- Confirm the real AI label; if it says keyword fallback, check Gemini key/quota and missing embeddings, then backfill using the provided script.
- Verify Google OIDC with a permitted account and check that production data remains after restarting the local server or redeploying.
- Capture evidence after each test. Record failures instead of inventing results.
