# Patching React Error `#301` (`Too many re-renders`) in `ChatView`

Use this guide whenever an upstream `t3code` update or a new T3 Pro patch causes `Minified React error #301` on thread or `/draft/...` routes.

---

## 1. Symptoms & Expected Errors

- **In T3 Code (production / Electron):**
  - The **T3 Pro Error** screen appears on `/draft/<id>` or `/<env>/<threadId>` immediately after launch or navigation.
  - Message:
    ```text
    Error: Minified React error #301; visit https://react.dev/errors/301 for the full message or use the non-minified dev environment for full errors and additional helpful warnings.
        at ls (t3code://app/assets/client-*.js:8:...)
        at ss (t3code://app/assets/client-*.js:8:...)
        at Zc (t3code://app/assets/client-*.js:8:...)
    ```
  - `ls` is React's `renderWithHooksAgain`, which throws when a single function component triggers `setState` synchronously during render **25+ times in a row**.
- **In Vitest / Playwright dev mode:**
  - `Error: Too many re-renders. React limits the number of renders to prevent an infinite loop.`
  - `The above error occurred in the <ChatView> component.`

---

## 2. Why This Happens

`ChatView` (`t3code/apps/web/src/components/ChatView.tsx`) calls render-phase state-sync hooks—specifically:
- `useIncrementalTimelineEntries` (`t3code/apps/web/src/hooks/useIncrementalTimelineEntries.ts`), which compares `visibleTurnItems`, `anchoredMessages`, `optimisticMessages`, etc. using strict reference equality (`===`) and calls `setState(...)` during render whenever any reference changes.
- `usePanelPresence` (`t3code/apps/web/src/panelAnimations.ts`), which compares `retained.value !== value` and calls `setRetained(...)` during render when `open` is `true`.

Upstream `t3code` relies on **React Compiler** (`vite:react-compiler`) to auto-memoize inline `.filter(...)`, `.flatMap(...)`, and object literals inside `ChatView`.

If any T3 Pro edit inside `ChatView.tsx` causes React Compiler to **bail out** of optimizing `ChatView` (for example, a direct `window.__t3proLastActivity = detail` assignment triggering `react(immutability)`), React Compiler stops memoizing `ChatView`. Every inline array or object becomes a fresh reference on every render, causing `useIncrementalTimelineEntries` or `usePanelPresence` to call `setState` on every render in an infinite `#301` loop.

---

## 3. How to Diagnose Locally (Without Touching Installed T3 Code)

1. **Check if React Compiler bailed out on `ChatView.tsx`:**
   ```powershell
   Push-Location "t3code"
   .\node_modules\.bin\vp lint apps/web/src/components/ChatView.tsx
   Pop-Location
   ```
   Look for `React Compiler skipped optimizing this component` or `react(immutability)` errors.

2. **Reproduce `#301` in isolated headless Chromium:**
   ```powershell
   Push-Location "t3code\apps\web"
   ..\..\node_modules\.bin\vp test run --project browser src/components/ChatView.browser.test.tsx -t "opening Settings without a page event"
   Pop-Location
   ```
   If Playwright's headless shell is missing, install it once with:
   ```powershell
   .\t3code\apps\web\node_modules\.bin\playwright.cmd install chromium-headless-shell
   ```

3. **Check `Component stack:` in T3 Pro Error:**
   `t3code/apps/web/src/main.tsx` hooks React 19's `onCaughtError` to store `errorInfo.componentStack` on `window.__t3proLastComponentStack` and log `[T3 Pro] Caught error:` to DevTools Console, and `t3code/apps/web/src/routes/__root.tsx` includes it in the **Copy error** report.

---

## 4. How to Patch It

In `t3code/apps/web/src/components/ChatView.tsx`:

1. **Explicitly memoize derived arrays/objects passed into render-phase sync hooks:**
   - `anchoredTimelineMessages` (`useMemo(..., [feedbackSubmissions, messages])`)
   - `serverTimelineRows` (`useMemo(() => serverVisibleTurnItems.filter(isCompleteTurnItemRow), [serverVisibleTurnItems])`)
   - `rightPanelPresenceValue` (`useMemo(() => ({ activeSurface: activeRightPanelSurface, surfaces: rightPanelState.surfaces }), [activeRightPanelSurface, rightPanelState.surfaces])`)
2. **Avoid mutating globals directly inside `ChatView`:**
   - Use `Reflect.set(window, "__t3proLastActivity", detail)` (or move the assignment into a helper outside `ChatView.tsx`) so React Compiler does not hit `react(immutability)` and skip `ChatView`.
3. **Verify & Rebuild:**
   - Re-run `ChatView.browser.test.tsx` to confirm zero `Too many re-renders` errors.
   - Rebuild `@t3tools/web` (`vp build` in `t3code/apps/web`).
   - Regenerate `patches/t3code.patch` as UTF-8 (`git -C t3code add -A; git -C t3code diff --cached --binary --output="../patches/t3code.patch"; git -C t3code reset` — never use PowerShell `>` redirection, which writes UTF-16LE) and update `patches/t3code-commit.txt` before committing.
