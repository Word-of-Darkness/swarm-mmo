# Instructions

- For SpacetimeDB, respect the rules under server/AGENTS.md
- When changing the data model, make sure to regenerate the react bindings and publish the new model locally
- Do not use emojis in the code or in the game
- Always ensure that `npm run build` actually works and throws no errors
- Also follow ./server/AGENTS.md
- After changing the tables/reducers, regenerate the bindings with `spacetime generate --lang typescript --out-dir client/src/generated --module-path server/spacetimedb`
- Try to implement game logic in pure functions that can be tested easily
- Each feature should be covered by playwright tests
- After implementing a feature, run the tests