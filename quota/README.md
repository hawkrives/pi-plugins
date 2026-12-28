# Quota

A Quota page for owners, from the sidebar or its tile on Home: how much is used of a claude.ai and a GitHub Copilot
subscription, and when it resets.

- **Sign-in**: each service once more, apart from the model providers. Tokens are kept in Pi's Secrets.
- **Reading**: as the page opens (numbers over a minute old) and on Refresh.
- **Sources**: `api.anthropic.com/api/oauth/usage` and `api.github.com/copilot_internal/user`. Neither is documented,
  so either may change.
