# B-tree Frontend Integration Guide

This README documents the B-tree UI's expected behavior and the backend API contract available in this repository. **This repository currently contains the Express/Neo4j backend only**; it does not include frontend source code or UI screenshot assets. The interaction flow below is therefore an integration guide based on the implemented API, not a verified description of an existing UI.

## UI screenshots

No frontend screenshots are present in this repository, so real UI screenshots cannot be embedded yet. Add screenshots captured from the running frontend under `docs/screenshots/` and link them here, for example:

```md
<img width="2930" height="1238" alt="image" src="https://github.com/user-attachments/assets/dbedd4da-6518-4271-a96b-cb77fbdc76bc" />

```

Recommended screenshots are the initial tree view, a selected node with its details/actions, and the tree after an edit or child deletion. These should be replaced with actual captures from the frontend project.

## Expected UI behavior

The API supports a frontend that can:

1. Load and render a nested binary tree, showing each node's value and identifier and its left/right children.
2. Retrieve a node's child relationships or the root tree when needed.
3. Update a node's value and/or index and reflect the returned node data in the view.
4. Insert an intermediary node between an existing parent and child.
5. Delete a selected parent's immediate left or right child. The backend removes that child and either promotes its sole child or reconnects its left/right subtrees when both exist.
6. Optionally request creation of a sample tree. The route exists, but its implementation in the current source is a placeholder and should not be treated as functional until completed.

After a successful mutation, the frontend should refresh the affected tree data (for example, by requesting the nested tree again) and show API validation or server errors to the user. The backend does not expose a general-purpose insert-value/search operation in the current implementation.

## Backend API reference

The server listens on port `3005` by default (`PORT` can override it). Requests and responses use JSON where applicable. The routes below are implemented in `server.js`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/btree/nested?rootId=<id>` | Returns a recursive tree rooted at `rootId` in a frontend-friendly shape: `{ value, nodeId, index, left, right }`. Defaults to `node_49` if `rootId` is omitted. Returns `404` if the root is not found. |
| `GET` | `/api/btree/tree` | Returns the root node with ID `rootTree` and its immediate children. This is a shallow root lookup, not the recursive tree endpoint. Returns `404` if the tree is not found. |
| `GET` | `/api/btree/node/:nodeId` | Returns one node's properties and its immediate outgoing child relationships. Returns `404` if the node does not exist. |
| `POST` | `/api/btree/create-sample` | Intended to create a sample tree. **Currently a stub**: the route contains a placeholder comment rather than the sample-tree implementation. |
| `PUT` | `/api/btree/node/:nodeId/update` | Updates the node's `value`, `index`, or both. Send JSON such as `{"value":"new value","index":2}`. Returns `{ success, node }`; returns `400` if neither field is supplied, `404` if the node is missing, or `500` on a server/database error. |
| `POST` | `/api/btree/node/create` | Inserts an intermediary node on an existing parent-child relationship. Required JSON fields: `parentId` and `childId`; optional fields: `intermediaryId`, `value`, and `index`. Returns `201` with the inserted node and relationship type. Supports existing `LEFT`, `RIGHT`, or `PARENT_OF` relationships. |
| `POST` | `/api/btree/:parentId/delete-child` | Deletes the immediate child specified by JSON `{"side":"left"}` or `{"side":"right"}`. A leaf child is removed; a child with one descendant promotes that descendant; with two descendants the subtrees are reattached. Returns `{ success, parentId, side, childId }` when successful. Invalid side values return `400`; missing parent/child cases return `404`. |

### Example requests

Fetch a nested tree:

```bash
curl 'http://localhost:3005/api/btree/nested?rootId=node_49'
```

Update a node:

```bash
curl -X PUT 'http://localhost:3005/api/btree/node/node_49/update' \
  -H 'Content-Type: application/json' \
  -d '{"value":"Updated value","index":1}'
```

Insert an intermediary node between existing nodes:

```bash
curl -X POST 'http://localhost:3005/api/btree/node/create' \
  -H 'Content-Type: application/json' \
  -d '{"parentId":"parent-id","childId":"child-id","value":"New node"}'
```

Delete a parent's left child:

```bash
curl -X POST 'http://localhost:3005/api/btree/parent-id/delete-child' \
  -H 'Content-Type: application/json' \
  -d '{"side":"left"}'
```

## Frontend/backend connection notes

- The backend enables CORS for `http://localhost:3000` in the current source. Configure the frontend to use that origin or update the backend CORS configuration to match the frontend's actual development origin.
- The API base URL in local development is `http://localhost:3005` unless `PORT` is changed.
- The backend uses Neo4j. Configure `NEO4J_URI`, `NEO4J_USER`, and `NEO4J_PASSWORD` for the database connection.
- Error responses generally include an `error` or `message` field; the child-delete route returns `{ success: false, error }` for failures.

## Scope and limitations

This documentation reflects the routes currently implemented in `server.js`. There is no frontend source, UI behavior implementation, or screenshot capture in this repository, so the exact layout, controls, and visual design remain to be documented from the frontend project itself. The sample-tree endpoint is currently incomplete.
