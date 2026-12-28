# Quota

A Quota tile on Home and a button in the coding app's sidebar, for owners: how much is used of a claude.ai and a GitHub
Copilot subscription and when it resets, and how much OpenRouter credit is left.

- **Sign-in**: each service apart from the model providers. Tokens and keys are kept in Pi's Secrets.
- **Reading**: as the page opens (numbers over a minute old) and on Refresh. A failed read keeps the old numbers.
- **Sources**: `api.anthropic.com/api/oauth/usage` and `api.github.com/copilot_internal/user`, neither documented, so
  either may change; OpenRouter's documented `/api/v1/key` and `/api/v1/credits`.

## OpenRouter

Paste a key; there are up to two, both optional.

| Key | Shows |
|---|---|
| The API key you use | What it used today, this week and this month (UTC), its limit and when that resets; the credit left if OpenRouter tells that key |
| A balance key | The credit left |

A balance key is a [management key](https://openrouter.ai/settings/management-keys) with access **Custom** and only
**Billing: Read Only**: it can neither spend nor change anything. Give it an expiry. A full management key can create API
keys and change the account, and the plugin can't tell what access a key has, so don't paste one.

There is no browser sign-in: it would make a new key that nothing uses. Disconnect deletes the keys from Pi; delete them
at OpenRouter to revoke them.

The page says when the credit is below $5, an amount you can change (0: never).
