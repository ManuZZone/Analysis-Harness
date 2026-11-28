import assert from 'node:assert/strict';
let input = ''; for await (const part of process.stdin) input += part;
const snapshot = JSON.parse(input);
async function post(body, token = process.env.SOURCE_UPLOAD_KEY) {
  return fetch('http://127.0.0.1:3481/v1/snapshots', {method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
assert.equal((await post(snapshot, 'incorrect')).status, 401);
assert.equal((await post({...snapshot, version:0})).status, 400);
const bad = structuredClone(snapshot); bad.tables[0].rows.push(bad.tables[0].rows[0]);
assert.equal((await post(bad)).status, 400);
const result = await post(snapshot); assert.equal(result.status, 201, await result.text());
assert.equal((await post(snapshot)).status, 409);
