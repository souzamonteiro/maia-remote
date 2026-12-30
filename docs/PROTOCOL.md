# Maia Remote Protocol Specification (v1)

## 1. WebSocket Signaling Protocol

All WebSocket messages are JSON objects with `version: 1`:

```json
{
  "version": 1,
  "type": "<message-type>",
  "payload": {},
  "requestId": "optional-correlation-id"
}
```

### Lifecycle & Authentication
1. **Server -> Client (`auth.challenge`):** Sent immediately on WebSocket connect with `{ "nonce": "<hex>" }`.
2. **Client -> Server (`device.register`):**
   - Payload: `{ "displayName": string, "platform": string, "mode": "host" | "controller", "publicKey"?: string, "signature"?: string }`
   - If `publicKey` is present, `signature` must be a valid base64 Ed25519 signature of `nonce`.
   - Server responds with `device.registered`: `{ deviceId, address, formattedAddress, verified, rtcConfig }`.

### Session Setup & Authorization
Each device can participate in one pending or active session at a time. A competing request returns error code `409` without notifying the busy device. Clients ignore closure notifications for unrelated session IDs.

1. **Controller -> Server (`session.request`):** `{ "targetAddress": "482719305", "permissions": { "viewScreen": true, "controlInput": true, "transferFiles": false } }`
2. **Server -> Controller (`session.pending`):** `{ sessionId, hostAddress, hostName }`
3. **Server -> Host (`session.incoming`):** `{ sessionId, controllerId, controllerAddress, controllerName, controllerPlatform, controllerVerified, controllerFingerprint, requestedPermissions }`
4. **Host -> Server (`session.authorize`):** `{ sessionId, accepted: boolean, permissions?, reason? }`
5. **Server -> Host (`session.started`) & Controller (`session.accepted`):** Transitions session to `active`. If declined, Controller receives `session.rejected`.
6. **Either Peer -> Server (`session.end`):** `{ sessionId }` — Server closes session and notifies peer (`session.closed`).

Verified controllers can be remembered by fingerprint after authorization. Automatic acceptance requires the host's separate unattended-access setting. Each requested permission must be covered by the saved grant. If a controller asks for fewer permissions, the session receives only that subset.

### WebRTC Relay (Active Sessions Only)
- `webrtc.offer`: `{ sessionId, sdp }`
- `webrtc.answer`: `{ sessionId, sdp }`
- `webrtc.iceCandidate`: `{ sessionId, candidate, sdpMid, sdpMLineIndex }`

---

## 2. WebRTC DataChannel Schemas

### `input` Channel (Ordered)
- `mouseMove`: `{ "kind": "mouseMove", "x": 0..1, "y": 0..1 }`
- `mouseDown` / `mouseUp`: `{ "kind": "mouseDown" | "mouseUp", "button": 0|1|2, "x": 0..1, "y": 0..1 }`
- `wheel`: `{ "kind": "wheel", "deltaX": number, "deltaY": number }`
- `keyDown` / `keyUp`: `{ "kind": "keyDown" | "keyUp", "code": string, "key": string }`
- `releaseAll`: `{ "kind": "releaseAll" }` (sent on blur or disconnect)

### `transfer` Channel (Ordered, Optional Permission)

Both peers may send after the authorized channel opens. Version 0.1.1 limits encoded messages to 64,000 UTF-8 bytes and sends files in 12 KiB chunks before base64 encoding. Receivers accept legacy chunks up to 16 KiB. Each direction supports one file at a time, up to 256 MiB, scoped to the session. The receiver checks the declared byte count before download. Clipboard messages carry text only and require a manual send or local opt-in for the current session. Received writes must not trigger automatic resends.

- `clipboard`: `{ "kind": "clipboard", "text": string, "id"?: string }`
- `clipboardAck`: `{ "kind": "clipboardAck", "id": string, "ok": boolean }` after the clipboard write succeeds or fails. Legacy messages without IDs require no response.
- `fileStart`: `{ "kind": "fileStart", "id": string, "name": string, "total": number }`
- `fileChunk`: `{ "kind": "fileChunk", "id": string, "data": "<base64>" }`
- `fileEnd`: `{ "kind": "fileEnd", "id": string }`
- `fileListRequest`: `{ "kind": "fileListRequest", "id": string, "path"?: string }` (controller requests directory listing from host when `transferFiles` is granted)
- `fileListResponse`: `{ "kind": "fileListResponse", "id": string, "currentPath"?: string, "parentPath"?: string | null, "homePath"?: string, "entries"?: Array<{ name, path, isDirectory, size }>, "truncated"?: boolean, "error"?: string }`
- `fileDownloadRequest`: `{ "kind": "fileDownloadRequest", "id": string, "path": string }` (controller requests host to stream a file back using `fileStart` / `fileChunk` / `fileEnd`)
- `fileDownloadError`: `{ "kind": "fileDownloadError", "id": string, "error": string }`
