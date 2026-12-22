# Prompts to paste into Claude Code

Use a new session for each phase, and set the permission mode to Plan before you send.

## First session

```
If this repository holds field-book-starter.zip, unzip it, move everything inside its field-book folder to the top level of the repository (replacing the README), and delete the zip. While we're only planning, unzip it to a temporary folder so you can read it.

Read docs/RULES.md, docs/BRIEF.md, docs/ENGINE.md and design/README.md. Then open every picture in design/screens so you know what we're building.

Plan Phase 0 only, and include creating CLAUDE.md from docs/RULES.md. Before you write the plan, tell me in plain language what you think this app is, and ask me about anything that's unclear or contradicts itself. I'm new to coding, so when I need to do something, tell me exactly what to click or type.
```

## Each phase after that

```
Read CLAUDE.md and docs/BRIEF.md, then plan Phase 1. Open the pictures and markup for every screen it touches before you plan.
```

Change the number each time.

## When a phase is done

```
Update CLAUDE.md with what's done, what's left, and any decisions we made. Then give me a short list of things to try on my phone.
```

Then create the pull request and merge it, so the next session starts from the finished work.

## When something is wrong

Say what you did, what happened, and what you expected. Attach a screenshot.

```
On the phone, closed: I painted a wide red wash, then opened the phone. The wash disappeared. It should have stayed where it was and kept drying.
```

## When a screen doesn't match the design

```
Screen 07 doesn't match design/screens/07-just-paint-open.jpg. Compare the two side by side, list every difference, then fix them.
```
