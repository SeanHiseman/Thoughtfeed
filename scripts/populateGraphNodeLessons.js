#!/usr/bin/env node

/**
 * Script to populate lessons for all knowledge graph nodes
 * Finds every knowledge graph and creates lessons for each node that doesn't have one
 *
 * Usage:
 *   node scripts/populateGraphNodeLessons.js [options]
 *
 * Options:
 *   --dry-run       Show what would be created without actually creating lessons
 *   --graph-id <id> Only process a specific graph
 *   --limit <n>     Limit number of nodes to process per graph
 */

import dotenv from 'dotenv';
import sequelize from '../databaseSetup.js';
import { KnowledgeGraphs, KnowledgeNodes } from '../models/relationships.js';
import { submitBatchJob } from '../functions/lessons/lessonGenerator.js';

dotenv.config();

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const limitIdx = args.indexOf('--limit');
const limit = limitIdx !== -1 ? parseInt(args[limitIdx + 1]) : null;
const graphIdIdx = args.indexOf('--graph-id');
const graphId = graphIdIdx !== -1 ? args[graphIdIdx + 1] : null;


/**
 * Process a single knowledge graph
 */
async function processGraph(graph) {
    console.log(`\nGraph: "${graph.title}"`);

    const nodes = await KnowledgeNodes.findAll({
        where: {
            graph_id: graph.graph_id,
            post_id: null
        },
        order: [['created_at', 'ASC']],
        raw: true
    });

    if (nodes.length === 0) {
        console.log(`  All nodes have lessons ✓`);
        return { created: 0, failed: 0, skipped: 0 };
    }

    const nodesToProcess = limit ? nodes.slice(0, limit) : nodes;
    const skipped = nodes.length - nodesToProcess.length;

    console.log(`  Found ${nodes.length} nodes without lessons`);
    if (skipped > 0) console.log(`  Processing ${nodesToProcess.length} (limit: ${limit})`);

    if (dryRun) {
        console.log(`  [DRY RUN] Would process ${nodesToProcess.length} nodes`);
        return { created: nodesToProcess.length, failed: 0, skipped };
    }

    try {
        const result = await submitBatchJob(nodesToProcess, graph.feed_id, graph.graph_id);
        return { created: result.processed, failed: result.failed, skipped };
    } catch (err) {
        console.error(`  ✗ Batch job failed:`, err.message);
        return { created: 0, failed: nodesToProcess.length, skipped };
    }
}

/**
 * Main function
 */
async function main() {
    try {
        console.log(`\nKnowledge Graph Node Lesson Population\n`);
        if (dryRun) console.log(`[DRY RUN MODE]\n`);

        await sequelize.authenticate();
        console.log('✓ Database connected');

        const query = graphId ? { graph_id: graphId } : {};
        const graphs = await KnowledgeGraphs.findAll({
            where: query,
            order: [['created_at', 'DESC']],
            raw: true
        });

        if (graphs.length === 0) {
            console.log('✗ No knowledge graphs found\n');
            process.exit(0);
        }

        console.log(`✓ Found ${graphs.length} knowledge graph(s)\n`);

        let totalCreated = 0;
        let totalFailed = 0;
        let totalSkipped = 0;

        for (const graph of graphs) {
            const result = await processGraph(graph);
            totalCreated += result.created;
            totalFailed += result.failed;
            totalSkipped += result.skipped;
        }

        console.log(`\n${'='.repeat(50)}`);
        console.log(`Created: ${totalCreated}`);
        if (totalFailed > 0) console.log(`Failed:  ${totalFailed}`);
        if (totalSkipped > 0) console.log(`Skipped: ${totalSkipped}`);
        console.log(`${'='.repeat(50)}\n`);

        if (dryRun) {
            console.log(`To execute: node scripts/populateGraphNodeLessons.js\n`);
        }

        process.exit(totalFailed > 0 ? 1 : 0);
    } catch (error) {
        console.error('\n✗ Fatal error:', error.message);
        process.exit(1);
    } finally {
        await sequelize.close();
    }
}

main();
