# A phone as the signing camera

Phone capture is optional. It requires a configured HTTPS deployment. The offline preview keeps typed writing, the practice inbox and scripted examples available. The current implementation supports a short-lived pairing code.

## Try one take

1. On the computer choose the destination and prepare any context. In the live camera panel enter the SignFlow access code, then choose **Use phone camera**.
2. On your own phone, open the displayed site at `/phone`. Type the eight digits within two minutes. Leave both screens open. Pairing alone makes no recognition request.
3. Match the two device labels and the six-digit verification number on both screens. These are temporary labels, not personal device identifiers. If anything differs, choose **Disconnect**. Otherwise choose **Numbers match** separately on each device.
4. Only with everyone’s permission, start the take on the phone. Keep your face, hands and upper body in frame. Watch for **Signing**. Choose **Finish** on the phone or **Finish on phone** on the computer. Review the English text on the computer before inserting.
5. Each connection ends after one take. **Disconnect** cancels pairing from either side. If the connection drops, keep the reviewed draft and start a fresh pair or use the computer camera. Never assume a failed take was delivered.

## Data and controls

The phone requests camera video for translation. Signing video goes to Sign-Speak over WebRTC. No microphone, screen capture, clipboard read, replay copy or media transfer to the computer is needed. [Sign-Speak’s terms](https://www.sign-speak.com/legal/customer) permit model training. Closing the connection cannot establish that provider records have been erased.

The SignFlow server can read the relayed transcript. It handles short-lived device labels, codes, confirmation state, camera status, transcript updates and the final text in process memory. The relay drops queued text after delivery or session expiry. No transcript history is stored by this route. Temporary rate counters include network addresses. The ordinary session service separately records issuance counts and times. Context, field contents, addresses, form selections and insertion controls remain on the computer. Each browser sees only its own pairing token. The phone never receives the computer’s access code or the permanent provider key.

For Chrome review, disclose the optional relay of provisional and final signed communications in the website policy, the store listing and the reviewer instructions. Verify the actual host, log settings and processor terms before publication. A reviewer can run the steps above, then repeat with **Disconnect** before finishing. The existing draft must stay intact.

## Deployment and bounds

- Serve the web app, `/phone`, `/api/phone` and session endpoints on the same trusted HTTPS origin configured by `SIGNFLOW_ORIGIN`. Route both devices to a single process. The server binds loopback behind the TLS proxy. Disable body, token and signed URL logging. Never put codes in URLs.
- Add only the intended extension and Windows origins to the normal allowlist. Pair creation authenticates the computer’s existing access code. Joining requires the first-party web origin and a fresh single-use code. Both confirmations are mandatory. Random per-device bearer tokens bind to the initiating origin and role. Only the phone token can authorize one ordinary recognition session under the computer’s existing pool, cap and lease limits. It grants no other API access.
- The server limits attempts to six joins and ten creations per socket address per minute, with at most 32 live pairs. Proxy addresses can share these limits. Pending pairs expire after two minutes, confirmed pairs after three. An eight-second missed heartbeat expires either side. Aborted requests and backgrounding close the local pairing. The other device detects closure by polling. It can take several seconds to notice a lost network. A restart discards all pairs.
- The TLS connection ends at the SignFlow relay, where the service can read the text. Keep both endpoints trusted. Refuse pairing if you did not initiate it.

## Offline verification

Run `node --experimental-strip-types --test tests/phone*.test.mjs` to exercise the real HTTP broker, the session route and client disconnect behavior with a deterministic clock and no provider connection. After the app build, `node tests/phone-ui.mjs` uses two isolated browser contexts, a canvas camera, the local broker and simulated WebRTC. These fixtures cannot establish live recognition quality, real phone camera behavior, server TLS configuration or device-specific permission behavior. Test those separately on an authorized deployment before announcing device support.
