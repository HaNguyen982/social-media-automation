import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Evaluates the checked-in workflow's supported expressions and edges on
// fixtures. HTTP is delegated to the test and never sent by this harness.
export type Json = Record<string, any>;

const workflow = JSON.parse(readFileSync(resolve(
  __dirname, '../../../n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json',
), 'utf8'));
export async function runWf03(
  body: Json,
  http: (name: string, method: string, url: string, body?: Json) => Promise<Json>,
  live = false,
  definition = workflow,
) {
  const nodes = new Map<string, Json>(definition.nodes.map((node: Json) => [node.name, node]));
  const outputs = new Map<string, Json>();
  const visited: string[] = [];
  let next: string | undefined = 'Webhook Trigger';
  let current: Json = { body };

  while (next) {
    const name: string = next;
    if (visited.includes(name)) throw new Error(`Unexpected workflow loop at ${name}`);
    visited.push(name);
    const node = nodes.get(name)!;
    const parameters = node.parameters;
    const lookup = (key: string) => ({ first: () => ({ json: outputs.get(key) }) });
    const now = { toISO: () => new Date().toISOString() };
    const evaluate = (value: unknown) => {
      if (typeof value !== 'string') return value;
      const expression = /^=\s*\{\{([\s\S]*)\}\}\s*$/.exec(value);
      return expression
        ? new Function('$json', '$', '$now', `return (${expression[1]})`)(current, lookup, now)
        : value;
    };

    let branch = 0;
    try {
      switch (node.type.split('.').at(-1)) {
        case 'webhook':
        case 'respondToWebhook':
          break;
        case 'code': {
          const input = { first: () => ({ json: current }), all: () => [{ json: current }] };
          const result = new Function('$input', '$json', '$', parameters.jsCode)(input, current, lookup);
          current = Array.isArray(result) ? result[0].json : result.json;
          break;
        }
        case 'set': {
          const values = Object.fromEntries(parameters.assignments.assignments.map(
            (assignment: Json) => [assignment.name, evaluate(assignment.value)],
          ));
          if (name === 'Prepare Publishing Request' && live) {
            Object.assign(values, { publishingMode: 'LIVE', bufferChannelId: 'fixture-channel' });
          }
          current = { ...(parameters.includeOtherFields ? current : {}), ...values };
          break;
        }
        case 'if': {
          const passes = parameters.conditions.conditions.every((condition: Json) => {
            const left = evaluate(condition.leftValue);
            if (condition.operator.operation === 'true') return left === true;
            if (condition.operator.operation === 'equals') return left === evaluate(condition.rightValue);
            throw new Error(`Unsupported fixture IF at ${name}`);
          });
          branch = passes ? 0 : 1;
          break;
        }
        case 'httpRequest': {
          if (node.retryOnFail === true) throw new Error(`Unexpected HTTP retry at ${name}`);
          const value = evaluate(parameters.jsonBody);
          current = await http(name, parameters.method ?? 'GET', evaluate(parameters.url),
            typeof value === 'string' ? JSON.parse(value) : value);
          break;
        }
        default:
          throw new Error(`Unsupported fixture node ${name}`);
      }
    } catch (error) {
      if (node.onError !== 'continueErrorOutput') throw error;
      current = { error: error instanceof Error ? error.message : 'Fixture failure' };
      branch = 1;
    }
    outputs.set(name, current);
    const destinations = definition.connections[name]?.main?.[branch] ?? [];
    if (destinations.length > 1) throw new Error(`Unsupported fixture fan-out at ${name}`);
    next = destinations[0]?.node;
  }
  return visited;
}
