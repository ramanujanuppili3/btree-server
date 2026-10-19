const express = require('express');
const cors = require('cors');
const neo4j = require('neo4j-driver');

const app = express();
const PORT = process.env.PORT || 3005;

// Neo4j connection
const driver = neo4j.driver(
  process.env.NEO4J_URI || 'bolt://localhost:7687',
  neo4j.auth.basic(
    process.env.NEO4J_USER || 'neo4j',
    process.env.NEO4J_PASSWORD || 'anujIN123'
  )
);

// Middleware
app.use(cors({
  origin: 'http://localhost:3000',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
  optionsSuccessStatus: 200
}));

app.use(express.json());

// Create sample tree
app.post('/api/btree/create-sample', async (req, res) => {
  const session = driver.session();
  
  try {
    // ... your existing code
  } catch (error) {
    res.status(500).json({ error: error.message });
  } finally {
    await session.close();
  }
});

// ✅ PUT: Update tree node value
app.put('/api/btree/node/:nodeId/update', async (req, res) => {
  const session = driver.session();

  try {
    const { nodeId } = req.params;
    const { value, index } = req.body;

    console.log(`🔧 Updating node: ${nodeId}`);
    console.log(`   New value: ${value}`);
    console.log(`   Index: ${index}`);

    // Validate input
    if (!value && index === undefined) {
      return res.status(400).json({ error: 'Must provide value or index to update' });
    }

    // Build update query
    let updateQuery = `MATCH (node:TreeNode {id: $nodeId}) SET `;
    const params = { nodeId };

    if (value !== undefined) {
      updateQuery += `node.value = $value`;
      params.value = value;
    }

    if (index !== undefined) {
      if (value !== undefined) updateQuery += ', ';
      updateQuery += `node.index = $index`;
      params.index = index;
    }

    updateQuery += ` RETURN node`;

    const result = await session.run(updateQuery, params);

    if (result.records.length === 0) {
      return res.status(404).json({ error: 'Node not found' });
    }

    const updatedNode = result.records[0].get('node');

    console.log(`✅ Node updated successfully`);

    res.json({
      success: true,
      node: {
        id: updatedNode.properties.id,
        index: updatedNode.properties.index,
        value: updatedNode.properties.value
      }
    });

  } catch (err) {
    console.error("❌ Error updating node:", err);
    res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// ✅ POST: Insert an intermediary node between an existing parent and child
app.post('/api/btree/node/create', async (req, res) => {
  const session = driver.session();

  try {
    const {
      parentId,
      childId,
      intermediaryId,
      value,
      index
    } = req.body;

    if (!parentId || !childId) {
      return res.status(400).json({
        error: 'parentId and childId are required'
      });
    }

    const middleId = intermediaryId || `node_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const middleValue = value !== undefined ? value : null;
    const middleIndex = index !== undefined ? index : null;

    // Find the existing relationship type between parent and child
    const relResult = await session.run(
      `
        MATCH (parent:TreeNode {id: $parentId})-[rel]->(child:TreeNode {id: $childId})
        RETURN type(rel) AS relType
      `,
      { parentId, childId }
    );

    if (relResult.records.length === 0) {
      return res.status(404).json({
        error: 'No parent-child relationship found'
      });
    }

    const relType = relResult.records[0].get('relType');

    // Only allow tree-style relationship types
    if (!['LEFT', 'RIGHT', 'PARENT_OF'].includes(relType)) {
      return res.status(400).json({
        error: `Unsupported relationship type: ${relType}`
      });
    }

    const query = `
      MATCH (parent:TreeNode {id: $parentId})-[oldRel]->(child:TreeNode {id: $childId})
      CREATE (middle:TreeNode {
        id: $middleId,
        value: $middleValue,
        index: $middleIndex
      })
      DELETE oldRel
      CREATE (parent)-[:${relType}]->(middle)
      CREATE (middle)-[:${relType}]->(child)
      RETURN middle
    `;


    console.log(`🔗 Inserting intermediary node between parent '${parentId}' and child '${childId}'   middleId: ${middleId},
      middleValue: ${middleValue},
      middleIndex: ${middleIndex}`);

    const result = await session.run(query, {
      parentId,
      childId,
      middleId,
      middleValue,
      middleIndex
    });

    if (result.records.length === 0) {
      return res.status(404).json({
        error: 'Unable to insert intermediate node'
      });
    }

    const newNode = result.records[0].get('middle');

    return res.status(201).json({
      success: true,
      insertedNode: {
        id: newNode.properties.id,
        value: newNode.properties.value,
        index: newNode.properties.index
      },
      parentId,
      childId,
      relationshipType: relType
    });

  } catch (err) {
    console.error('❌ Error inserting intermediary node:', err);
    return res.status(500).json({ error: err.message });
  } finally {
    await session.close();
  }
});

// Fetch B-tree node
app.get('/api/btree/node/:nodeId', async (req, res) => {
  const session = driver.session();
  
  try {
    const { nodeId } = req.params;
    
    const result = await session.run(
      `MATCH (node:TreeNode {id: $nodeId})
       OPTIONAL MATCH (node)-[r]->(child:TreeNode)
       RETURN node, collect({relation: type(r), child: child}) as children`,
      { nodeId }
    );
    
    if (result.records.length > 0) {
      const record = result.records[0];
      res.json({
        node: record.get('node').properties,
        children: record.get('children').filter(c => c.child !== null)
      });
    } else {
      res.status(404).json({ message: 'Node not found' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  } finally {
    await session.close();
  }
});

// Get entire tree
app.get('/api/btree/tree', async (req, res) => {
  const session = driver.session();
  
  try {
    const result = await session.run(
      `MATCH (root:TreeNode {id: 'rootTree'})
       OPTIONAL MATCH (root)-[r]->(child:TreeNode)
       RETURN root, collect(DISTINCT child) as children`
    );
    
    if (result.records.length > 0) {
      const record = result.records[0];
      res.json({
        root: record.get('root').properties,
        children: record.get('children').filter(c => c !== null).map(c => c.properties)
      });
    } else {
      res.status(404).json({ message: 'Tree not found' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  } finally {
    await session.close();
  }
});


app.get('/api/btree/nested', async (req, res) => {
  const session = driver.session();

  try {
    const rootId = req.query.rootId || 'node_49';

    const result = await session.run(
      `
      MATCH (root:TreeNode {id: $rootId})
      OPTIONAL MATCH (root)-[:LEFT|RIGHT*0..]->(node:TreeNode)
      WITH collect(DISTINCT node) AS nodes

      UNWIND nodes AS parent
      OPTIONAL MATCH (parent)-[relationship:LEFT|RIGHT]->(child:TreeNode)

      RETURN nodes,
             collect({
               parentId: parent.id,
               relationshipType: type(relationship),
               child: child
             }) AS edges
      `,
      { rootId }
    );

    if (result.records.length === 0) {
      return res.status(404).json({
        error: `Root node '${rootId}' not found`
      });
    }

    const record = result.records[0];
    const nodes = record.get('nodes');
    const edges = record.get('edges');

    const nodeMap = new Map();

    nodes
      .filter(node => node !== null)
      .forEach(node => {
        nodeMap.set(node.properties.id, {
          value: node.properties.value,
          nodeId: node.properties.id,
          index: node.properties.index,
          left: null,
          right: null
        });
      });

    edges
      .filter(edge => edge.child !== null)
      .forEach(edge => {
        const parent = nodeMap.get(edge.parentId);
        const child = nodeMap.get(edge.child.properties.id);

        if (!parent || !child) {
          return;
        }

        if (edge.relationshipType === 'LEFT') {
          parent.left = child;
        }

        if (edge.relationshipType === 'RIGHT') {
          parent.right = child;
        }

        // Supports trees that use PARENT_OF relationships.
        if (edge.relationshipType === 'PARENT_OF') {
          if (!parent.left) {
            parent.left = child;
          } else if (!parent.right) {
            parent.right = child;
          }
        }
      });

    const tree = nodeMap.get(rootId);

    if (!tree) {
      return res.status(404).json({
        error: `Root node '${rootId}' not found`
      });
    }

    return res.json(tree);
  } catch (error) {
    console.error('Error fetching nested tree:', error);

    return res.status(500).json({
      error: error.message
    });
  } finally {
    await session.close();
  }
});

/**
 * POST /api/btree/:parentId/delete-child
 * body: { side: 'left' | 'right' }
 *
 * Extensive logging added for all decision points.
 */
app.post('/api/btree/:parentId/delete-child', async (req, res) => {
  const requestIp = req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress;
  const parentId = req.params.parentId;
  const sideRaw = req.body && req.body.side;
  const side = typeof sideRaw === 'string' ? sideRaw.toLowerCase() : undefined;

  console.log('--- DELETE-CHILD request START -------------------------------------');
  console.log('Incoming request to /api/btree/%s/delete-child from IP=%s', parentId, requestIp);
  console.log('Request body:', JSON.stringify(req.body));

  if (!parentId) {
    console.warn('Validation failed: missing parentId in URL');
    console.log('--- DELETE-CHILD request END (bad request) ------------------------');
    return res.status(400).json({ success: false, error: 'parentId is required in the URL' });
  }

  if (side !== 'left' && side !== 'right') {
    console.warn('Validation failed: invalid side value:', sideRaw);
    console.log('--- DELETE-CHILD request END (bad request) ------------------------');
    return res.status(400).json({ success: false, error: 'body.side must be "left" or "right"' });
  }

  console.log('Validated params: parentId=%s, side=%s', parentId, side);

  const session = driver.session();
  const rel = side === 'left' ? 'LEFT' : 'RIGHT';
  try {
    console.log('Running nested-style lookup to match /api/btree/nested');

    const nestedFetchQ = `
      MATCH (root:TreeNode {id: $parentId})
      OPTIONAL MATCH (root)-[:LEFT|RIGHT*0..]->(node:TreeNode)
      WITH collect(DISTINCT node) AS nodes

      UNWIND nodes AS parent
      OPTIONAL MATCH (parent)-[relationship:LEFT|RIGHT]->(child:TreeNode)

      RETURN nodes,
             collect({
               parentId: parent.id,
               relationshipType: type(relationship),
               childId: child.id,
               childIndex: child.index
             }) AS edges
    `;

    const nestedRes = await session.run(nestedFetchQ, { parentId });
    console.log('nested lookup records:', nestedRes.records.length);

    if (nestedRes.records.length === 0) {
      await session.close();
      return res.status(404).json({ success: false, error: 'Parent not found' });
    }

    const record = nestedRes.records[0];
    const nodes = record.get('nodes') || [];
    const edges = record.get('edges') || [];

    const nodeMap = new Map();

    nodes.filter(n => n !== null).forEach(n => {
      const id = n.properties.id;
      const value = n.properties.value;
      const index = n.properties.index;

      nodeMap.set(id, {
        value,
        nodeId: id,
        index,
        left: null,
        right: null
      });
    });

    edges.filter(e => e && e.childId).forEach(e => {
      const parent = nodeMap.get(e.parentId);
      const child = nodeMap.get(e.childId);

      if (!parent || !child) return;

      if (e.relationshipType === 'LEFT') parent.left = child;
      if (e.relationshipType === 'RIGHT') parent.right = child;
    });

    const parentNode = nodeMap.get(parentId);
    if (!parentNode) {
      await session.close();
      return res.status(404).json({ success: false, error: 'Parent not found in nested map' });
    }

    const chosenChild = side === 'left' ? parentNode.left : parentNode.right;
    if (!chosenChild) {
      await session.close();
      return res.status(404).json({ success: false, error: `Parent has no immediate ${side} child` });
    }

    const childId = chosenChild.nodeId;

    const relRes = await session.run(
      `MATCH (p:TreeNode {id:$parentId})-[r]->(c:TreeNode {id:$childId})
       RETURN type(r) AS relType LIMIT 1`,
      { parentId, childId }
    );

    const actualRel = relRes.records.length > 0 ? relRes.records[0].get('relType') : rel;

    console.log('Chosen child from nested tree:', { parentId, side, childId, actualRel });

    let hasLeft = false;
    let hasRight = false;

    const childCheck = await session.run(
      `MATCH (c:TreeNode {id:$childId})
       OPTIONAL MATCH (c)-[:LEFT]->(:TreeNode)
       OPTIONAL MATCH (c)-[:RIGHT]->(:TreeNode)
       RETURN EXISTS((c)-[:LEFT]->(:TreeNode)) AS hasLeft,
              EXISTS((c)-[:RIGHT]->(:TreeNode)) AS hasRight`,
      { childId }
    );

    if (childCheck.records.length > 0) {
      hasLeft = !!childCheck.records[0].get('hasLeft');
      hasRight = !!childCheck.records[0].get('hasRight');
    }

    // then continue with your delete/reparent logic using childId/hasLeft/hasRight

console.log('Immediate child chosen: childId=%s, actualRel=%s, hasLeft=%s, hasRight=%s', childId, actualRel, hasLeft, hasRight);

// Then continue with the transaction logic using childId, hasLeft, hasRight.
// Important: when deleting the relationship, match the actual relationship type that exists:
//
// Example for delete-no-grandchildren branch (use parameterized type check):
//
// MATCH (parent:TreeNode {id:$parentId})-[r]->(child:TreeNode {id:$childId})
// WHERE type(r) = $actualRel
// DELETE r
// DETACH DELETE child
//
// And when promoting a grandchild, create the new relationship using the intended side (LEFT or RIGHT),
// e.g., MERGE (parent)-[:LEFT]->(l) if side === 'left'

    // Begin a transaction for the modification steps
    const tx = session.beginTransaction();
    console.log('Transaction started');

    if (!hasLeft && !hasRight) {
      console.log('Branch: child has NO grandchildren -> delete child node');
      const q = `
        MATCH (parent:TreeNode {id:$parentId})-[r:${rel}]->(child {id:$childId})
        DELETE r
        DETACH DELETE child
      `;
      const result = await tx.run(q, { parentId, childId });
      console.log('Executed delete-no-grandchildren query, summary:', result.summary.counters.toString());
    } else if (hasLeft && !hasRight) {
      console.log('Branch: child has ONLY LEFT grandchild -> promote left grandchild');
      const q = `
        MATCH (parent:TreeNode {id:$parentId})-[r:${rel}]->(child:TreeNode {id:$childId})-[:LEFT]->(l)
        DELETE r
        MERGE (parent)-[:${rel}]->(l)
        WITH child
        DETACH DELETE child
      `;
      const result = await tx.run(q, { parentId, childId });
      console.log('Executed promote-left query, summary:', result.summary.counters.toString());
    } else if (!hasLeft && hasRight) {
      console.log('Branch: child has ONLY RIGHT grandchild -> promote right grandchild');
      const q = `
        MATCH (parent:TreeNode {id:$parentId})-[r:${rel}]->(child:TreeNode {id:$childId})-[:RIGHT]->(ri)
        DELETE r
        MERGE (parent)-[:${rel}]->(ri)
        WITH child
        DETACH DELETE child
      `;
      const result = await tx.run(q, { parentId, childId });
      console.log('Executed promote-right query, summary:', result.summary.counters.toString());
    } else {
      console.log('Branch: child has BOTH grandchildren -> complex reattach for side=%s', side);

      if (side === 'left') {
        console.log('Left-deletion semantics: promote left subtree and attach right subtree at far right');
        const q = `
          MATCH (parent:TreeNode {id:$parentId})-[r:LEFT]->(child:TreeNode {id:$childId})
          MATCH (child)-[:LEFT]->(l)
          MATCH (child)-[:RIGHT]->(ri)
          DELETE r
          MERGE (parent)-[:LEFT]->(l)
          WITH l, ri, child
          MATCH (l)-[:RIGHT*0..]->(rightmost)
          WHERE NOT (rightmost)-[:RIGHT]->()
          MERGE (rightmost)-[:RIGHT]->(ri)
          WITH child
          DETACH DELETE child
        `;
        const result = await tx.run(q, { parentId, childId });
        console.log('Executed both-grandchildren-left query, summary:', result.summary.counters.toString());
      } else {
        console.log('Right-deletion semantics: promote right subtree and attach left subtree at far left');
        const q = `
          MATCH (parent:TreeNode {id:$parentId})-[r:RIGHT]->(child:TreeNode {id:$childId})
          MATCH (child)-[:LEFT]->(l)
          MATCH (child)-[:RIGHT]->(ri)
          DELETE r
          MERGE (parent)-[:RIGHT]->(ri)
          WITH ri, l, child
          MATCH (ri)-[:LEFT*0..]->(leftmost)
          WHERE NOT (leftmost)-[:LEFT]->()
          MERGE (leftmost)-[:LEFT]->(l)
          WITH child
          DETACH DELETE child
        `;
        const result = await tx.run(q, { parentId, childId });
        console.log('Executed both-grandchildren-right query, summary:', result.summary.counters.toString());
      }
    }

    // Commit transaction
    await tx.commit();
    console.log('Transaction committed successfully');

    // Close session
    await session.close();
    console.log('Session closed');

    console.log('--- DELETE-CHILD request END (success) ----------------------------');
    return res.json({ success: true, parentId, side, childId });
  } catch (err) {
    // Attempt to close session in error path
    try {
      console.error('Error during delete-child operation:', err && err.stack ? err.stack : err);
      await session.close();
      console.log('Session closed after error');
    } catch (closeErr) {
      console.error('Failed to close Neo4j session after error:', closeErr && closeErr.stack ? closeErr.stack : closeErr);
    }
    console.log('--- DELETE-CHILD request END (error) ------------------------------');
    return res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
});

app.listen(PORT, () => {
  console.log(`✓ btree-server running on http://localhost:${PORT}`);
  console.log(`✓ CORS enabled for http://localhost:3001`);
});

process.on('exit', () => driver.close());