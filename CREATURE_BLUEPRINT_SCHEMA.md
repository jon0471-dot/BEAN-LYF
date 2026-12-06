# Companion identity schema v1

The active desktop companion identity is stored in SQLite. Its fields are:

- `id`: stable UUID.
- `name`: required, maximum 48 characters.
- `appearance`: required user-authored description, maximum 1,200 characters.
- `personality`: required description, maximum 500 characters.
- `purpose`: required description, maximum 500 characters.
- `accent`: validated six-digit hexadecimal color.
- `is_active`: boolean with at most one active companion.
- `created_at`, `updated_at`: UTC timestamps.

This is an identity record, not generated artwork, executable code or a complete creature brain. Future visual and behavior assets must use separately versioned, validated asset and action schemas. Never execute imported package contents.
