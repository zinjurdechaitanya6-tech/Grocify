# Grocify — Technical Documentation

Grocify is a responsive pantry inventory and shared shopping-list PWA. This folder records the implementation that exists in this repository; it does not imply external integrations or a trained prediction model.

## Documents

- [Architecture](architecture.md): runtime, storage, components, and design decisions.
- [Data flow](data-flow.md): API contracts, client persistence, offline behavior, and sync.
- [Modules](modules.md): responsibilities by source file and feature.
- [Dataset and model](dataset-and-model.md): current rule-based restock logic and its limits.
- [Execution log](execution-log.md): implementation notes and checks actually run.

## Validation convention

For each change, record the exact command and its observed result. Distinguish syntax checks from browser or integration checks. Do not describe an unrun check as passed. Use `npm start` to run the app in an environment that permits local network listeners, then open `http://localhost:3000`.
