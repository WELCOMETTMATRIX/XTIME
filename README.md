# ⚡ XTIME — The Next Generation of Interactive Streaming

<p align="center">
  <strong>Watch. Explore. Control. Without Touch.</strong><br/>
  An immersive streaming experience powered by hand tracking, eye tracking, and interactive technology.
</p>

<p align="center">
  <a href="https://xtik.lovable.app">🌐 Live Application</a> ·
  <a href="https://github.com/WELCOMETTMATRIX">💻 GitHub</a>
</p>

---

## 🌌 Overview

Welcome to **XTIME** — an innovative interactive streaming platform designed to transform how people discover, watch, and interact with live content.

Inspired by the immersive, vertical browsing experience of TikTok, XTIME brings Twitch live streams into a new interface where users can navigate content using natural movements.

Instead of relying exclusively on traditional touch controls, XTIME introduces hands-free interaction through **eye tracking and hand tracking**.

Users can explore live channels, switch between streams, access channel information, discover past broadcasts, and interact with platform controls through supported gestures and gaze-based commands.

The goal is to create a more natural, accessible, and immersive way to experience live streaming.

## 🎯 Core Vision

XTIME combines streaming discovery with computer vision and gesture-based interaction.

The platform aims to provide:

- A vertical, swipe-inspired live streaming experience.
- Eye-controlled navigation between streams.
- Hand gesture controls for browsing and interaction.
- Hands-free access to channel information.
- Interactive Twitch channel discovery.
- Access to past streams and available broadcasts.
- A modern interface designed for desktop and compatible devices.
- Alternative touch and mouse controls when tracking is unavailable.

## 👁️ Eye Tracking

Eye tracking introduces a new way to navigate streaming content.

Depending on device and tracking support, users can interact with the interface through gaze-based controls.

Potential functionality includes:

- Look toward the next stream to navigate.
- Look toward the previous stream to return.
- Gaze-based selection of interface elements.
- Focus on channel information to open additional details.
- Hands-free browsing through supported interface commands.

Eye tracking should include configurable dwell times and safeguards against accidental selections.

## ✋ Hand Tracking and Gesture Controls

XTIME is designed to support natural hand interactions without requiring a physical controller.

Supported gesture functionality depends on the implemented tracking system.

Potential interactions include:

| Gesture / Action | Intended Function |
|---|---|
| Swipe upward | Next live stream |
| Swipe downward | Previous live stream |
| Point | Select an interface element |
| Open palm | Pause or activate a supported command |
| Pinch | Confirm a selection |
| Hand movement | Navigate interactive controls |

Additional gesture commands can provide access to:

- Twitch channel pages.
- Channel descriptions and information.
- Social and external channel links.
- Available past broadcasts.
- Stream information.
- Additional interactive interface features.

## 📺 Twitch Streaming Experience

XTIME focuses on making live content discovery feel immediate and engaging.

### Vertical Stream Discovery

The streaming interface is designed around a vertical browsing experience.

Users can move between available live streams without returning to a traditional channel directory after every selection.

### Channel Information

Users can access relevant information about the streamer and channel, including available:

- Channel name and profile.
- Stream title and category.
- Live status.
- Channel descriptions.
- External links.
- Available past broadcasts.

### Past Streams

Where Twitch makes past broadcasts available, users can explore previously recorded streams and access their playback links.

## 🏗️ Platform Architecture

XTIME combines several technology areas to deliver its interactive experience.

| Component | Purpose |
|---|---|
| Frontend Interface | Vertical streaming experience and interactive UI |
| Eye Tracking | Gaze-based navigation and selection |
| Hand Tracking | Gesture recognition and interaction |
| Twitch Integration | Live channel and streaming information |
| Video Playback | Stream viewing experience |
| Interaction Engine | Converts recognized movements into interface commands |

The availability of individual capabilities depends on browser permissions, device compatibility, supported tracking technology, and Twitch integration.

## 🔐 Privacy and Security

Camera-based interaction requires responsible handling of user privacy.

XTIME should follow these principles:

- Request camera permission only when tracking is activated.
- Clearly communicate when camera tracking is running.
- Avoid collecting unnecessary camera data.
- Prefer local processing of tracking information where supported.
- Never expose private credentials or API secrets.
- Protect Twitch integration credentials.
- Provide alternative navigation methods.
- Allow users to disable tracking whenever they choose.

**Privacy matters:** Hand and eye tracking should be designed to support interaction without unnecessarily recording or storing biometric information.

## ♿ Accessibility and Compatibility

XTIME aims to make interactive streaming accessible across different devices and interaction preferences.

The experience should support:

- Mouse navigation.
- Touchscreen navigation.
- Keyboard controls.
- Hand tracking on compatible devices.
- Eye tracking on compatible devices.
- Adjustable tracking sensitivity.
- Alternative controls when camera access is unavailable.

## 🧭 Development

This project was built with [Lovable](https://lovable.dev).

- **Ship faster:** Describe what you want to build and Lovable handles the code.
- **Stay in sync:** Every change made in Lovable is committed straight to this repository.
- **Full ownership:** This code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

### Run Locally

Requirements:

- Node.js
- npm
- Git

Install and start the development server:

```bash
git clone <this-repository-url>
cd <repository-name>
npm install
npm run dev
```

Use the scripts defined in `package.json` for additional development, testing, and production-build tasks.

## 🚀 Development Roadmap

- [ ] Expand the vertical Twitch live-stream discovery experience.
- [ ] Improve eye-tracking navigation.
- [ ] Expand hand gesture recognition.
- [ ] Introduce configurable gesture commands.
- [ ] Improve channel information displays.
- [ ] Expand past broadcast discovery.
- [ ] Improve camera permission and privacy controls.
- [ ] Enhance desktop and mobile compatibility.
- [ ] Improve accessibility and alternative navigation.
- [ ] Continue evolving the XTIME interaction experience.

*Roadmap items describe development objectives and are not a representation that every feature is already implemented.*

## 🌐 Official Links

**Live Application:**  
https://xtik.lovable.app

**Development:**  
Built with [Lovable](https://lovable.dev)

**Streaming Integration:**  
[Twitch](https://www.twitch.tv/)

**Technology Focus:**  
Eye Tracking · Hand Tracking · Gesture Recognition · Interactive Streaming

---

<p align="center">
  <strong>⚡ XTIME</strong><br/>
  Your Eyes. Your Hands. Your Streaming Experience.<br/>
  <em>The Future of Interactive Streaming Starts Here.</em>
</p>
