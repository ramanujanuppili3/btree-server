'use strict';

jest.mock('neo4j-driver', () => ({
  auth: { basic: jest.fn(() => 'mock-auth') },
  driver: jest.fn()
}));

const neo4j = require('neo4j-driver');
const request = require('supertest');

function record(values) {
  return { get: key => values[key] };
}

describe('B-Tree server API', () => {
  let app;
  let session;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();

    session = {
      run: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
      beginTransaction: jest.fn()
    };

    neo4j.auth.basic.mockReturnValue('mock-auth');
    neo4j.driver.mockReturnValue({
      session: jest.fn(() => session),
      close: jest.fn().mockResolvedValue(undefined)
    });

    app = require('../server');
  });

  test('returns 400 when updating a node without value or index', async () => {
    const response = await request(app)
      .put('/api/btree/node/node_49/update')
      .send({});

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Must provide value or index to update' });
  });

  test('updates a node value and index', async () => {
    session.run.mockResolvedValue({
      records: [record({
        node: { properties: { id: 'node_49', value: 'Updated', index: 2 } }
      })]
    });

    const response = await request(app)
      .put('/api/btree/node/node_49/update')
      .send({ value: 'Updated', index: 2 });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.node).toEqual({ id: 'node_49', value: 'Updated', index: 2 });
  });

  test('returns 404 when updating a missing node', async () => {
    session.run.mockResolvedValue({ records: [] });

    const response = await request(app)
      .put('/api/btree/node/missing/update')
      .send({ value: 'Updated' });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Node not found' });
  });

  test('returns 400 when create is missing parentId or childId', async () => {
    const response = await request(app)
      .post('/api/btree/node/create')
      .send({ parentId: 'node_49' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('parentId and childId are required');
  });

  test('inserts an intermediary node into a LEFT relationship', async () => {
    session.run
      .mockResolvedValueOnce({ records: [record({ relType: 'LEFT' })] })
      .mockResolvedValueOnce({
        records: [record({
          middle: { properties: { id: 'node_new', value: 'Middle', index: 1 } }
        })]
      });

    const response = await request(app)
      .post('/api/btree/node/create')
      .send({
        parentId: 'node_49',
        childId: 'node_50',
        intermediaryId: 'node_new',
        value: 'Middle',
        index: 1
      });

    expect(response.status).toBe(201);
    expect(response.body.relationshipType).toBe('LEFT');
    expect(response.body.insertedNode.id).toBe('node_new');
  });

  test('returns 404 when no parent-child relationship exists', async () => {
    session.run.mockResolvedValue({ records: [] });

    const response = await request(app)
      .post('/api/btree/node/create')
      .send({ parentId: 'node_49', childId: 'missing' });

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('No parent-child relationship found');
  });

  test('fetches a single node and children', async () => {
    session.run.mockResolvedValue({
      records: [record({
        node: { properties: { id: 'node_49', value: 'Root', index: 0 } },
        children: [{ relation: 'LEFT', child: { id: 'node_50' } }]
      })]
    });

    const response = await request(app).get('/api/btree/node/node_49');

    expect(response.status).toBe(200);
    expect(response.body.node.id).toBe('node_49');
    expect(response.body.children).toHaveLength(1);
  });

  test('returns 404 for a missing single node', async () => {
    session.run.mockResolvedValue({ records: [] });

    const response = await request(app).get('/api/btree/node/missing');

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Node not found');
  });

  test('fetches shallow root and children', async () => {
    session.run.mockResolvedValue({
      records: [record({
        root: { properties: { id: 'rootTree', value: 'Root', index: 0 } },
        children: [{ properties: { id: 'node_49', value: 'Child', index: 1 } }]
      })]
    });

    const response = await request(app).get('/api/btree/tree');

    expect(response.status).toBe(200);
    expect(response.body.root.id).toBe('rootTree');
    expect(response.body.children).toHaveLength(1);
  });

  test('builds a nested tree with left and right children', async () => {
    const root = { properties: { id: 'node_49', value: 'Root', index: 0 } };
    const left = { properties: { id: 'node_50', value: 'Left', index: 1 } };
    const right = { properties: { id: 'node_51', value: 'Right', index: 2 } };

    session.run.mockResolvedValue({
      records: [record({
        nodes: [root, left, right],
        edges: [
          { parentId: 'node_49', relationshipType: 'LEFT', child: left },
          { parentId: 'node_49', relationshipType: 'RIGHT', child: right }
        ]
      })]
    });

    const response = await request(app).get('/api/btree/nested?rootId=node_49');

    expect(response.status).toBe(200);
    expect(response.body.nodeId).toBe('node_49');
    expect(response.body.left.nodeId).toBe('node_50');
    expect(response.body.right.nodeId).toBe('node_51');
  });

  test('returns 404 for a missing nested root', async () => {
    session.run.mockResolvedValue({ records: [] });

    const response = await request(app).get('/api/btree/nested?rootId=missing');

    expect(response.status).toBe(404);
  });

  test('validates delete-child side', async () => {
    const response = await request(app)
      .post('/api/btree/node_49/delete-child')
      .send({ side: 'middle' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('body.side must be "left" or "right"');
  });

  test('deletes a leaf child through a transaction', async () => {
    const parent = { properties: { id: 'node_49', value: 'Root', index: 0 } };
    const child = { properties: { id: 'node_50', value: 'Child', index: 1 } };

    session.run
      .mockResolvedValueOnce({
        records: [record({
          nodes: [parent, child],
          edges: [{ parentId: 'node_49', relationshipType: 'LEFT', childId: 'node_50', childIndex: 1 }]
        })]
      })
      .mockResolvedValueOnce({ records: [record({ relType: 'LEFT' })] })
      .mockResolvedValueOnce({
        records: [record({ hasLeft: false, hasRight: false })]
      });

    const tx = {
      run: jest.fn().mockResolvedValue({}),
      commit: jest.fn().mockResolvedValue(undefined)
    };
    session.beginTransaction.mockReturnValue(tx);

    const response = await request(app)
      .post('/api/btree/node_49/delete-child')
      .send({ side: 'left' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, parentId: 'node_49', side: 'left', childId: 'node_50' });
    expect(tx.run).toHaveBeenCalled();
    expect(tx.commit).toHaveBeenCalled();
  });

  test('returns 404 when delete-child cannot find its parent', async () => {
    session.run.mockResolvedValue({ records: [] });

    const response = await request(app)
      .post('/api/btree/missing/delete-child')
      .send({ side: 'left' });

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('Parent not found');
  });

  test('returns 500 when Neo4j lookup throws', async () => {
    session.run.mockRejectedValue(new Error('Neo4j unavailable'));

    const response = await request(app).get('/api/btree/tree');

    expect(response.status).toBe(500);
    expect(response.body.error).toBe('Neo4j unavailable');
  });

  test('create-sample opens and closes a session', async () => {
    const response = await request(app).post('/api/btree/create-sample');

    expect(response.status).toBe(200);
    expect(session.close).toHaveBeenCalled();
  });
});
