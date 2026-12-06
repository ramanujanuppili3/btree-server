# B-Tree Microservice

## Microservice Purpose

`btree-server` is a REST microservice that manages a binary-tree data structure in a Neo4j graph database and exposes it to client applications through JSON APIs.

The service is intended for applications that need to:

- Store tree nodes and `LEFT`, `RIGHT`, or `PARENT_OF` relationships in Neo4j.
- Retrieve a shallow view or a complete nested tree.
- Update node values and indexes.
- Insert intermediate nodes between existing parent and child nodes.
- Delete left or right children while preserving or reattaching the remaining subtree.
- Act as the backend for a binary-tree viewer or editor.

The server is built with Node.js, Express, CORS, and the official Neo4j JavaScript driver.

## API Reference

The server listens on port `3005` by default. Set `PORT` to change it.

### Fetch a Nested Tree

```http
GET /api/btree/nested?rootId=<nodeId>
```

Returns the complete tree below `rootId` in a frontend-friendly nested shape:

```json
{
  "value": "AA7CE2",
  "nodeId": "node_49",
  "index": 0,
  "left": null,
  "right": null
}
```

- `rootId` is optional and defaults to `node_49`.
- Traverses `LEFT` and `RIGHT` relationships.
- Returns `404` if the root node cannot be found.
- Returns `500` for Neo4j or server errors.

Example:

```bash
curl "http://localhost:3005/api/btree/nested?rootId=node_49"
```

### Fetch the Root and Immediate Children

```http
GET /api/btree/tree
```

Queries the node identified by `id: rootTree` and returns that root together with its immediate children.

```json
{
  "root": { "id": "rootTree", "value": "Root", "index": 0 },
  "children": []
}
```

- Returns `404` when `rootTree` does not exist.
- This endpoint is a shallow lookup, not a recursive tree response.

### Fetch a Single Node

```http
GET /api/btree/node/:nodeId
```

Returns a node's properties and its immediate outgoing child relationships.

```json
{
  "node": { "id": "node_49", "value": "AA7CE2", "index": 0 },
  "children": [
    {
      "relation": "LEFT",
      "child": { "id": "node_50", "value": "BFEF07", "index": 1 }
    }
  ]
}
```

- Returns `404` when the node cannot be found.

### Update a Node

```http
PUT /api/btree/node/:nodeId/update
Content-Type: application/json
```

Request body:

```json
{
  "value": "Updated value",
  "index": 2
}
```

At least one of `value` or `index` is required.

- Updates only the properties supplied in the request.
- Returns the updated node.
- Returns `400` when neither property is supplied.
- Returns `404` when the node cannot be found.

Example:

```bash
curl -X PUT "http://localhost:3005/api/btree/node/node_49/update" \
  -H "Content-Type: application/json" \
  -d '{"value":"Updated value","index":2}'
```

### Insert an Intermediate Node

```http
POST /api/btree/node/create
Content-Type: application/json
```

Request body:

```json
{
  "parentId": "node_49",
  "childId": "node_50",
  "intermediaryId": "node_new",
  "value": "New node",
  "index": 1
}
```

The service finds the existing relationship between `parentId` and `childId`, removes it, creates the new node, and recreates the relationship on both sides.

- `parentId` and `childId` are required.
- `intermediaryId` is optional; the service generates an ID when omitted.
- Supported relationship types are `LEFT`, `RIGHT`, and `PARENT_OF`.
- Returns `201` with the inserted node and relationship type.
- Returns `404` when no parent-child relationship exists.

Example:

```bash
curl -X POST "http://localhost:3005/api/btree/node/create" \
  -H "Content-Type: application/json" \
  -d '{"parentId":"node_49","childId":"node_50","value":"New node","index":1}'
```

### Delete an Immediate Child

```http
POST /api/btree/:parentId/delete-child
Content-Type: application/json
```

Request body:

```json
{
  "side": "left"
}
```

The `side` value must be `left` or `right`.

Deletion behavior depends on the removed child:

- **No children:** the child is deleted directly.
- **One child:** the remaining child is promoted into the deleted child's position.
- **Two children:** the two subtrees are reconnected according to left or right deletion rules.

Success response:

```json
{
  "success": true,
  "parentId": "node_49",
  "side": "left",
  "childId": "node_50"
}
```

- Returns `400` for an invalid side or missing URL parameter.
- Returns `404` when the parent or requested child is missing.
- Returns `500` when database modification fails.

Example:

```bash
curl -X POST "http://localhost:3005/api/btree/node_49/delete-child" \
  -H "Content-Type: application/json" \
  -d '{"side":"left"}'
```

### Create a Sample Tree

```http
POST /api/btree/create-sample
```

This route is currently a placeholder. It opens a Neo4j session and reserves the request for future sample-tree generation, but the implementation is not complete.

## Neo4j Integration

The service uses `neo4j-driver` to connect to Neo4j over the Bolt protocol.

Default connection:

- URI: `bolt://localhost:7687`
- User: `neo4j`
- Password: `anujIN123` unless overridden
- Database: Neo4j's configured default database

The connection is created once when `server.js` starts:

```javascript
const driver = neo4j.driver(
  process.env.NEO4J_URI || 'bolt://localhost:7687',
  neo4j.auth.basic(
    process.env.NEO4J_USER || 'neo4j',
    process.env.NEO4J_PASSWORD || 'anujIN123'
  )
);
```

Nodes use the `TreeNode` label and contain these properties:

- `id`: unique string identifier
- `value`: displayed node value
- `index`: numeric tree position or sort index

Relationships represent tree structure:

- `LEFT`
- `RIGHT`
- `PARENT_OF`

The API creates a Neo4j session for each operation and closes it in a `finally` block. Child deletion uses a Neo4j transaction so relationship changes and node deletion are committed together.

## Neo4j CRUD Query Examples

Use the following Cypher examples in Neo4j Browser or Cypher Shell.

### Create a Node

```cypher
CREATE (n:TreeNode {
  id: 'node_49',
  value: 'AA7CE2',
  index: 0
})
RETURN n;
```

Create a left child:

```cypher
MATCH (parent:TreeNode {id: 'node_49'})
CREATE (child:TreeNode {
  id: 'node_50',
  value: 'BFEF07',
  index: 1
})
CREATE (parent)-[:LEFT]->(child)
RETURN parent, child;
```

Create a right child:

```cypher
MATCH (parent:TreeNode {id: 'node_49'})
CREATE (child:TreeNode {
  id: 'node_51',
  value: '7D706C',
  index: 2
})
CREATE (parent)-[:RIGHT]->(child)
RETURN parent, child;
```

### Read Nodes

Find a node by ID:

```cypher
MATCH (n:TreeNode {id: 'node_49'})
RETURN n;
```

Find immediate children and relationship types:

```cypher
MATCH (n:TreeNode {id: 'node_49'})-[r]->(child:TreeNode)
RETURN n, type(r) AS relationshipType, child
ORDER BY relationshipType;
```

Find the complete tree below a root:

```cypher
MATCH (root:TreeNode {id: 'node_49'})
MATCH (root)-[:LEFT|RIGHT*0..]->(node:TreeNode)
RETURN DISTINCT node;
```

### Update a Node

Update both value and index:

```cypher
MATCH (n:TreeNode {id: 'node_49'})
SET n.value = 'Updated value',
    n.index = 2
RETURN n;
```

Update only the value:

```cypher
MATCH (n:TreeNode {id: 'node_49'})
SET n.value = 'B-Tree Root'
RETURN n;
```

### Insert an Intermediate Node

Replace an existing relationship with a node in the middle:

```cypher
MATCH (parent:TreeNode {id: 'node_49'})-[oldRel:LEFT]->
      (child:TreeNode {id: 'node_50'})
CREATE (middle:TreeNode {
  id: 'node_new',
  value: 'New node',
  index: 1
})
DELETE oldRel
CREATE (parent)-[:LEFT]->(middle)
CREATE (middle)-[:LEFT]->(child)
RETURN parent, middle, child;
```

### Delete a Relationship

Delete a left-child relationship without deleting the child:

```cypher
MATCH (parent:TreeNode {id: 'node_49'})-[r:LEFT]->
      (child:TreeNode {id: 'node_50'})
DELETE r
RETURN parent, child;
```

Detach and delete a node and its remaining outgoing relationships:

```cypher
MATCH (n:TreeNode {id: 'node_50'})
DETACH DELETE n;
```

Delete a node only after checking that it has no outgoing children:

```cypher
MATCH (n:TreeNode {id: 'node_50'})
WHERE NOT (n)-[:LEFT|RIGHT]->(:TreeNode)
DETACH DELETE n;
```

## Setup and Run

Install dependencies:

```bash
npm install
```

Set Neo4j environment variables:

```bash
export NEO4J_URI="bolt://localhost:7687"
export NEO4J_USER="neo4j"
export NEO4J_PASSWORD="your-password"
export PORT=3005
```

Start the server:

```bash
node server.js
```

The service will listen on `http://localhost:3005` by default.

## CORS and Frontend Integration

The server currently allows requests from:

```text
http://localhost:3000
```

If the frontend runs on another origin, update the `origin` value in `server.js` or use an environment-driven CORS configuration.

## Known Limitations

- `/api/btree/create-sample` is a placeholder route and does not yet create sample data.
- The implementation mixes `LEFT`/`RIGHT` traversal with limited `PARENT_OF` support.
- Neo4j credentials include a fallback password in source code and should be replaced with environment variables or a secrets manager.
- The `main` endpoint and other routes use Neo4j's default database; explicit database selection is not configured.
- Delete and reparent behavior should be covered with integration tests before production use.
