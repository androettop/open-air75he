# Contributing

Bug reports, documentation fixes and code contributions are welcome.

## Conventions

- Follow the style of the surrounding code and keep each pull request focused on
  one change.
- Use Conventional Commits. The project uses them to automate releases.
  Examples include `fix(web): restore keyboard selection` and
  `feat(firmware): add a lighting effect`.
- If you change the USB protocol or the format of settings saved on the keyboard,
  explain how existing firmware, configurators and saved profiles are affected.
  Update the relevant code and [technical docs](docs/TECHNICAL.md) in the same PR.

## Before opening a pull request

- For web or protocol changes, run `npm ci`, `npm run build`, `npm run lint`,
  `npm run typecheck` and `npm run doctor`. CI uses Node.js 24.
- For firmware changes, build using the [firmware instructions](firmware/README.md).
  If you test on a physical Air75 HE, describe what you tried and what happened.
  For configurator changes, mention whether you used demo mode or real hardware.
- In the PR description, explain what changed, why and how you tested it.
  For bug reports, include reproduction steps, expected and actual behaviour,
  and relevant firmware and browser versions.

## AI-assisted contributions

AI-generated code is welcome and subject to the same review as any other
contribution. Make sure you understand the changes you submit, verify that they
work and can explain them during review.
