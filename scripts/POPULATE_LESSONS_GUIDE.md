# Knowledge Graph Node Lesson Population

This script automatically creates lessons for all nodes in your knowledge graphs that don't already have lessons.

## Quick Start

```bash
node scripts/populateGraphNodeLessons.js
```

## Usage

### Preview what would happen (dry run)
```bash
node scripts/populateGraphNodeLessons.js --dry-run
```

### Process only a specific graph
```bash
node scripts/populateGraphNodeLessons.js --graph-id <graph_id>
```

### Limit to N nodes per graph (useful for testing)
```bash
node scripts/populateGraphNodeLessons.js --limit 5
```

### Combine options
```bash
node scripts/populateGraphNodeLessons.js --graph-id <id> --limit 10
```

## How It Works

For each node without a lesson:

1. Uses the node's `title` as the lesson prompt
2. Creates an educational lesson using the same AI model as regular lesson generation
3. Attaches the lesson to the knowledge graph's feed and the node's topic
4. Updates the node's `post_id` with the generated lesson
5. Queues background tasks (widgets, concepts extraction)

## Requirements

- `.env` file configured with database and AI credentials
- Valid `XAI_API_KEY` for lesson generation
- Database with populated `knowledge_graphs` and `knowledge_nodes` tables
- Each node must have a valid `topic_id` and the graph's `feed_id` must exist
