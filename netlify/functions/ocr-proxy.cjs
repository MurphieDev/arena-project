'use strict';
// Reads text from a betting-slip image. Requires a signed-in user; the OCR key lives in Netlify settings only.
const https = require('https');
const querystring = require('querystring');
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, HttpError, authUid, parseBody } = require('./_lib/http.cjs');

function postForm(data) {
  return new Promise((resolve, reject) => {
    const body = querystring.stringify(data);
    const r = https.request({
      hostname: 'api.ocr.space', path: '/parse/image', method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { reject(new Error('OCR service sent an unreadable answer')); } });
    });
    r.on('error', reject);
    r.setTimeout(25000, () => r.destroy(new Error('OCR timed out')));
    r.write(body); r.end();
  });
}

exports.handler = handle(async (event) => {
  await authUid(event, getCtx());
  const key = process.env.OCR_SPACE_API_KEY;
  if (!key) throw new HttpError(503, 'OCR is not set up yet');
  const { imageBase64, mimeType } = parseBody(event);
  if (typeof imageBase64 !== 'string' || !imageBase64) throw new HttpError(400, 'An image is required');
  if (imageBase64.length > 8 * 1024 * 1024) throw new HttpError(413, 'That image is too large');
  const image = imageBase64.startsWith('data:') ? imageBase64 : `data:${mimeType || 'image/jpeg'};base64,${imageBase64}`;
  return postForm({ base64Image: image, apikey: key, language: 'eng', isOverlayRequired: 'false', detectOrientation: 'true', scale: 'true', OCREngine: '2', isTable: 'true' });
});
