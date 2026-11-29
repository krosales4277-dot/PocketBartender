---
name: apple-hig-interaction-design
description: "Interaction and flow design for Pocket Bartender following Apple's Human Interface Guidelines: navigation, sheets, gestures with tap alternatives, safe areas, feedback, empty and error states, onboarding, microcopy. Use when designing or reviewing how a feature works."
metadata:
  roster-id: S22
  owner: ux-designer-apple-hig
---

# HIG interaction design

Check Apple's current Human Interface Guidelines (developer.apple.com/design/human-interface-guidelines) for Navigation, Sheets, Gestures, Feedback and Onboarding when designing a new pattern.

## Structure
- Tab bar (bottom, exactly five): **Home**, **Snap**, **My bar**, **Favourites**, **Settings**. The console ("Agents", `/console`) is not a tab: it is a Settings row shown to `super_admin` only. Tab bar hidden on console chat/proposal pages and `/auth/*`. Full model: `docs/design/app-flows.md`.
- Core flow: Snap → Confirm ingredients (editable chips, add box) → Results (ranked; "can make now" first) → Recipe. Each step reachable without the camera (manual entry).
- Use sheets for short tasks (edit an ingredient, filters); push navigation for drill-down (results → recipe).
- Confirmations that remove or publish (clear bar/data, Approve, Reject) are alert-style `alertdialog`s: Cancel first, action last, focus on Cancel.

## Interaction rules
- Thumb reach: primary actions in the bottom third; respect safe areas.
- Every gesture (swipe to remove chip, drag) has a visible tap alternative (WCAG 2.5.7).
- Immediate feedback: pressed states, progress while the photo is analysed ("Looking at your bar…"), clear success.
- Empty states teach the next step; errors say what happened and what to do, in plain words, no codes.
- Don't ask twice for what we already know (My bar, preferences) (WCAG 3.3.7).
- Help ("How to install", "How it works") in the same place on every screen (WCAG 3.2.6).

## Content
- Short, friendly, second person. Alcohol labels and mocktail options always visible (see `responsible-drinking-content`).
- Outbound article links say they open the publisher's site (D5).
- Permission prompts (camera) only right before use, with a one-line reason.

## Deliverables
User flows, wireframes with states, microcopy, and acceptance criteria that `qa-engineer` can test. Visual polish comes from Sable.
