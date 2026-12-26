# Maia Remote — Technical and Commercial Project Proposal

- **Project:** Maia Remote
- **Target Repository:** `souzamonteiro/maia-remote`
- **Ecosystem:** Maia Platform
- **Document Status:** Formal Proposal

---

## Executive Summary

**Maia Meet** already incorporates a substantial portion of the infrastructure required to build a remote desktop solution comparable to AnyDesk, including screen capture, video encoding and transmission, real-time communication, and connection signaling.

This proposal outlines the creation of an independent project, **Maia Remote**, designed to reuse proven components from Maia Meet without carrying the overhead of a full videoconferencing stack. The objective is to deliver a cross-platform, lightweight, secure, and intuitive remote access solution capable of operating both on **Maia Platform** infrastructure and on private corporate servers.

---

## 1. Leveraging Existing Maia Meet Infrastructure

A review of the [Maia Meet repository](https://github.com/souzamonteiro/maia-meet) confirms that its current architecture provides a strong foundation for this initiative. Specifically, functional peer-to-peer (P2P) WebRTC communication is already operational, independent of the experimental C++ Selective Forwarding Unit (SFU).

### Component Reuse and Gap Analysis

| Component | Status in Maia Remote |
| :--- | :--- |
| Screen capture | Reuse and extend with native OS capture |
| Video compression | Reuse WebRTC pipeline initially |
| Real-time streaming | Reuse |
| Peer-to-peer (P2P) communication | Reuse |
| Node.js signaling server | Adapt |
| WebSocket transport | Reuse |
| STUN/TURN infrastructure | Reuse |
| HTML/CSS/JS user interface | Adapt |
| C++ SFU | Not required initially |
| Remote mouse control | Implement |
| Remote keyboard control | Implement |
| Device identification | Implement |
| Session authorization | Implement |

The primary architectural distinction between videoconferencing and remote desktop access lies in OS-level input control: while a web browser can capture screen contents, security sandboxes prevent it from freely controlling the host operating system's mouse and keyboard. Consequently, a lightweight native application is required on the controlled machine.

---

## 2. User Experience and Interface Design

Maia Remote will be distributed as a single unified application capable of both initiating and receiving connections, eliminating the need to install separate client and server binaries.

### Proposed Main Interface

```text
+-------------------------------------------------------------------+
|  Maia Remote                                                      |
|  Remote access made simple.                                       |
+-------------------------------------------------------------------+
|                                                                   |
|  Ready to receive connections                                     |
|  Your Maia Address:                                               |
|                                                                   |
|      482 719 305                                                  |
|                                                                   |
|  Share this address with the technician assisting you.            |
|                                                                   |
+-------------------------------------------------------------------+
|                                                                   |
|  Connect to another computer                                      |
|  [ Enter remote address                      ]  [ Connect ]       |
|                                                                   |
+-------------------------------------------------------------------+
|  Encrypted connections                                    v0.1.0  |
+-------------------------------------------------------------------+
```

### Session Authorization Prompt

End users only need to launch the application and share their 9-digit address with the support technician—requiring no manual IP configuration, router port forwarding, or VPN setup. Upon receiving an incoming request, the host displays an explicit authorization dialog:

```text
+-------------------------------------------------------------------+
|  Remote Access Request                                            |
+-------------------------------------------------------------------+
|  Technical Support — Enterprise would like to access your PC.     |
|                                                                   |
|  Requested Permissions:                                           |
|   [x] View my screen                                              |
|   [x] Control mouse and keyboard                                  |
|   [ ] Transfer files                                              |
|                                                                   |
|                              [ Decline ]        [ Accept ]        |
+-------------------------------------------------------------------+
```

---

## 3. Proposed System Architecture

The central server is primarily responsible for device discovery, participant authentication, and connection negotiation. Whenever network conditions permit, video streams and input events flow directly between peers (P2P). This design is commercially advantageous as it significantly reduces bandwidth consumption on central VPS infrastructure. When direct P2P connectivity is blocked by strict NATs or firewalls, a TURN server acts as a fallback relay.

### System Architecture and Network Topology

```mermaid
flowchart LR
    Controller["Controller Client (Desktop / Web / Mobile)"]
    Host["Controlled Host (Native App)"]
    Signaling["Central Server (Signaling, Registry & Auth)"]
    Relay["STUN / TURN Relay"]

    Controller <-->|"WebSocket (Signaling & Presence)"| Signaling
    Host <-->|"WebSocket (Signaling & Presence)"| Signaling

    Controller <-->|"Direct P2P (WebRTC Media + DataChannel)"| Host

    Controller -.->|"ICE / Fallback Relay"| Relay
    Host -.->|"ICE / Fallback Relay"| Relay
```

### Communication Channels

WebRTC natively provides the transport mechanisms required, eliminating the need to design a custom video transport protocol or implement a proprietary codec from scratch.

| Channel | Purpose |
| :--- | :--- |
| **WebRTC Media Track** | Real-time transmission of the remote desktop video stream |
| **WebRTC DataChannel (Primary)** | Low-latency mouse events, keyboard events, and control commands |
| **WebRTC DataChannel (Secondary)** | Clipboard synchronization and file transfer (future phase) |
| **WebSocket** | Signaling, presence management, and session negotiation |

### Connection and Authorization Sequence

```mermaid
sequenceDiagram
    autonumber
    participant C as Controller Client
    participant S as Central Signaling Server
    participant T as STUN / TURN
    participant H as Controlled Host

    H->>S: Register device ID & cryptographic identity (WebSocket)
    C->>S: Request session with Host ID (9-digit address)
    S->>H: Forward incoming session request & requested permissions
    H->>H: Display user consent dialog
    H-->>S: User clicks Accept (grants scoped permissions)
    S-->>C: Session authorized; begin ICE/SDP negotiation
    C->>T: Gather ICE candidates
    H->>T: Gather ICE candidates
    C<<->>S: Exchange SDP Offer/Answer & ICE candidates
    S<<->>H: Exchange SDP Offer/Answer & ICE candidates
    C<<->>H: Establish encrypted P2P WebRTC Media Track & DataChannel
    Note over C,H: Direct P2P active (or via TURN relay if NAT blocks direct path)
```

---

## 4. Native Implementation and Multi-Modal Strategy

The application core should be implemented in **C++**, paired with a clean operating system abstraction layer to support Windows, Linux, and macOS uniformly.

### Platform Abstraction Matrix

| Capability | Windows | Linux | macOS |
| :--- | :--- | :--- | :--- |
| **Screen Capture** | DXGI Desktop Duplication | X11 / PipeWire | ScreenCaptureKit |
| **Mouse & Keyboard Input** | `SendInput` | XTest / `libei` | `CGEvent` |
| **Hardware-Accelerated Encoding** | Media Foundation | VA-API | VideoToolbox |
| **UI Layer** | WebView2 | WebKitGTK | WKWebView |

### OS-Specific Engineering Considerations

- **Linux:** X11 and Wayland sessions must be handled via distinct backends (e.g., PipeWire + `libei` for Wayland; X11 + XTest for legacy sessions).
- **macOS:** Explicit user authorization for Accessibility and Screen Recording permissions must be requested and verified.
- **Windows:** Protected desktop surfaces (e.g., UAC prompts, lock screens) and elevated processes require dedicated privilege and session handling.

### Operational Modes

```mermaid
flowchart TD
    Core["Maia Remote C++ Core & OS Abstraction"]
    Desktop["Maia Remote Desktop (Full Native: Controller & Host)"]
    Web["Maia Remote Web (Browser Controller via Maia Meet JS)"]
    Mobile["Maia Remote Mobile (iOS / Android Controller)"]

    Core --> Desktop
    Desktop <-->|"WebRTC P2P / TURN"| Web
    Desktop <-->|"WebRTC P2P / TURN"| Mobile
```

1. **Maia Remote Desktop:** Full native application capable of both controlling remote machines and being controlled.
2. **Maia Remote Web:** Allows technicians to access a client's computer directly from a web browser without installing local software, reusing a substantial portion of Maia Meet's existing JavaScript client.
3. **Maia Remote Mobile:** Enables remote access from smartphones and tablets, initially operating in controller-only mode.

---

## 5. Performance Engineering and Optimization Strategy

Establishing a connection is only the baseline; delivering a fluid, responsive user experience is the primary engineering challenge. Desktop workloads differ fundamentally from camera video: during activities such as text editing, most of the screen remains static, making continuous full-frame encoding inefficient.

Optimization will be executed in two distinct generations:

### Generation 1 — Conventional WebRTC
- Standard VP8 or H.264 video codecs.
- Adaptive resolution and frame rate scaling.
- Hardware-accelerated encoding and decoding where available.
- Priority queuing for mouse and keyboard DataChannel events.
- Network congestion control.

### Generation 2 — Maia Remote Engine
- Dirty-region detection to identify modified screen areas.
- Selective region updates to minimize payload size.
- Content-aware compression (differentiating sharp text, static UI, and motion/video).
- Local cursor rendering for zero-latency pointer feedback.
- Adaptive encoding tuned to screen content characteristics.
- Reduced CPU and bandwidth usage when the screen is idle.

Rather than building a custom codec upfront, the product will first be validated using established WebRTC technologies.

### Target Engineering Metrics

*Note: The values below represent initial engineering targets, not measured benchmark results.*

| Metric | Initial Target |
| :--- | :--- |
| **Resolution** | 1920 × 1080 |
| **Frame Rate** | Up to 30 FPS |
| **LAN Latency** | < 80 ms |
| **Internet Latency** | < 150 ms (under favorable network conditions) |
| **Bandwidth (Office Workloads)** | 0.5–2 Mbps |
| **Bandwidth (Dynamic Content)** | 2–8 Mbps |

---

## 6. Repository Organization

The `souzamonteiro/maia-remote` repository will follow a modular layout aligned with Maia Meet's philosophy of small, independent, auditable components with minimal external dependencies:

```text
maia-remote/
├── core/
│   ├── capture/
│   ├── encoder/
│   ├── decoder/
│   ├── transport/
│   ├── input/
│   ├── session/
│   └── security/
├── platform/
│   ├── windows/
│   ├── linux/
│   └── macos/
├── client/
│   ├── desktop/
│   ├── web/
│   └── mobile/
├── server/
│   ├── signaling/
│   ├── registry/
│   ├── authentication/
│   └── audit/
├── protocol/
├── deploy/
│   ├── docker/
│   ├── nginx/
│   └── systemd/
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── security/
│   └── benchmarks/
├── docs/
├── CMakeLists.txt
├── AGENTS.md
├── ARCHITECTURE.md
├── ROADMAP.md
├── SECURITY.md
├── LICENSE
└── README.md
```

Once Maia Remote is validated, shared real-time communication components between Maia Meet and Maia Remote may be extracted into a common library (e.g., `maia-rtc`). This refactoring will be deferred until after initial product validation.

---

## 7. Security Architecture (Security by Design)

Because remote desktop software provides direct control over host systems, security must be embedded into the architecture from the first commit rather than added retroactively.

- **Separation of Identity and Authentication:** The 9-digit Maia Address serves strictly as a device identifier and **must never function as a password**.
- **Cryptographic Device Identity:** Each installation generates and maintains a unique cryptographic key pair.
- **Session-Scoped Authorization:** Every session must be explicitly authenticated, authorized by the local user, and bound to granular permissions.
- **User Transparency and Control:**
  - Mandatory explicit confirmation before any session begins.
  - Persistent visual indicator while a remote session is active.
  - Prominent local "Disconnect" button for immediate session termination.
- **Operational Safeguards:**
  - Rate limiting on connection attempts.
  - Automatic release of all pressed/modifier keys upon unexpected disconnection.
  - Digital code signing for all distributed executables.
  - Comprehensive server-side and local audit logging.
- **Unattended Access:** Excluded from v1.0; to be introduced in a subsequent phase with strong authentication and explicit administrative policies.

---

## 8. Development Roadmap

The estimated timeline to reach a controlled commercial pilot is **8 to 16 weeks**, factoring in component reuse from Maia Meet and AI-assisted development workflows. Final estimates remain subject to a detailed audit of the existing Maia Meet codebase.

```mermaid
flowchart LR
    P1["01. Proof of Concept (1-2 wks)"]
    P2["02. Internet Connectivity (1-2 wks)"]
    P3["03. Cross-Platform App (2-4 wks)"]
    P4["04. Security & Performance (2-4 wks)"]
    P5["05. Commercial Pilot (2-4 wks)"]

    P1 --> P2 --> P3 --> P4 --> P5
```

| Phase | Milestone | Estimated Duration | Key Deliverables |
| :--- | :--- | :--- | :--- |
| **01** | **Proof of Concept** | 1–2 weeks | Screen capture, WebRTC streaming, remote viewing, and mouse/keyboard control over LAN |
| **02** | **Internet Connectivity** | 1–2 weeks | Device identification, signaling, STUN/TURN traversal, and session authorization |
| **03** | **Cross-Platform Application** | 2–4 weeks | Windows, Linux, and macOS builds, plus executable packaging and distribution |
| **04** | **Security & Performance** | 2–4 weeks | Security audit, penetration/security testing, reconnection handling, and latency optimization |
| **05** | **Commercial Pilot** | 2–4 weeks | Controlled deployment at the pilot partner organization (Elton's company) and selected customers |

---

## 9. Commercial Potential and Ecosystem Integration

Maia Remote creates strong strategic synergy with other Maia Platform products, enabling an integrated customer support ecosystem rather than a standalone AnyDesk competitor.

### Integrated Support Workflow

```mermaid
flowchart LR
    User["Customer (WhatsApp)"]
    Connect["Maia Connect (AI Triage)"]
    Tech["Support Technician"]
    Remote["Maia Remote (Remote Session)"]
    Meet["Maia Meet (Video Conference)"]
    Central["Corporate Support Hub (Audit & Records)"]

    User -->|"1. Initiates contact"| Connect
    Connect -->|"2. Escalates unresolved issue"| Tech
    Tech -->|"3. Starts remote control"| Remote
    Tech -.->|"4. Optional video call"| Meet
    Remote -->|"5. Logs session"| Central
    Meet -->|"5. Logs call"| Central
```

1. A customer initiates contact via WhatsApp.
2. **Maia Connect** performs automated AI triage.
3. If the issue requires human intervention, it is escalated to a technician.
4. The technician initiates a remote support session via **Maia Remote**.
5. If needed, a videoconference is launched via **Maia Meet**.
6. All interactions and session logs are recorded in the corporate support hub.

### Commercialization Models

- Managed cloud hosting and SaaS subscriptions.
- Corporate licensing and private on-premise server deployments.
- White-label branding and custom enterprise integrations.
- Potential to retain an open-source core while monetizing enterprise features and infrastructure.

---

## 10. Recommendations and Next Steps

Proceeding with this project is recommended under a strict guiding principle: **simplicity for the user and modularity for the developer.**

Rather than attempting to replicate AnyDesk's full feature set in the first release, the MVP should focus on executing four core actions reliably:
1. Launch the application.
2. Enter a remote address.
3. Authorize the connection.
4. Control the remote computer smoothly.

With a pilot customer and real-world validation environment already available, the immediate next step is to initialize the `souzamonteiro/maia-remote` project—establishing the detailed architecture, protocol specifications, initial codebase, documentation, diagrams, test suite, and agent development guidelines.

---

**Open Hardware. Open Software. Open Possibilities.**
