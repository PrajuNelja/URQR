# Stage 1 - Desktop and Tablet PWA Install Checklist

Date: 2026-12-04
Target: URQR Manager POS
Environment: Local production build / Chrome

## 1. Production PWA build

- [x] Frontend production build completed successfully.
- [x] TypeScript compilation passed.
- [x] manifest.webmanifest generated.
- [x] Service worker generated.
- [x] Workbox precache generated.
- [x] Production preview served at http://127.0.0.1:4173/.

## 2. Desktop Chrome installation

- [x] Application opened in Chrome using production preview.
- [x] Chrome displayed the app installation option.
- [x] Application installation completed.
- [x] Installed application launched in standalone window.
- [x] Verify application name and icon.
- [x] Verify primary POS screen loads correctly.

## 3. Tablet Chrome installation

- [ ] Open production preview on tablet.
- [ ] Verify responsive POS layout.
- [ ] Install PWA using Chrome installation option.
- [ ] Launch installed application in standalone mode.
- [ ] Verify navigation and primary POS screen.

## 4. Offline and persistence checks

- [ ] Load application online before disconnecting.
- [ ] Disconnect network and verify offline behavior.
- [ ] Verify expected offline screen or indicator.
- [ ] Reconnect network and verify recovery.
- [ ] Verify service worker controls the application.

## 5. Evidence and sign-off

- Production build: PASS
- Desktop Chrome install and standalone launch: PASS
- Desktop standalone launch: PASS
- Tablet install and standalone launch: PENDING
- Offline validation: PENDING

Note: Only completed checks are marked PASS. Pending checks require manual validation on the respective device.


