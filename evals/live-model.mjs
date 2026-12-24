// Connects an evaluation to a live model, from command-line options. Sends
// synthetic data only. Stops before a call that could pass the spending limit, or
// when the provider refuses a call that would be refused again.
import { parseArgs } from 'node:util';

import {
  createGeminiModel,
  createOpenAIModel,
} from '../packages/ai/dist/index.js';

const providers = {
  gemini: { create: createGeminiModel, key: 'GEMINI_API_KEY' },
  openai: { create: createOpenAIModel, key: 'OPENAI_API_KEY' },
};

/** `extra` describes further options, and `defaultRepeats` how often to run. */
export function connect(command, { extra = {}, defaultRepeats = '3' } = {}) {
  const usage = `Usage: pnpm ${command} --provider <gemini|openai> --model <name> (--free | --input-price <USD per million tokens> --output-price <USD per million tokens> --max-usd <limit>) [--repeats ${defaultRepeats}]`;
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((argument) => argument !== '--'),
    options: {
      provider: { type: 'string' },
      model: { type: 'string' },
      free: { type: 'boolean', default: false },
      'input-price': { type: 'string' },
      'output-price': { type: 'string' },
      'max-usd': { type: 'string' },
      repeats: { type: 'string', default: defaultRepeats },
      ...extra,
    },
  });
  const provider = Object.hasOwn(providers, values.provider ?? '')
    ? providers[values.provider]
    : undefined;
  const [inputPrice, outputPrice, maxUsd, repeats] = [
    values.free ? 0 : values['input-price'],
    values.free ? 0 : values['output-price'],
    values.free ? 0 : values['max-usd'],
    values.repeats,
  ].map(Number);
  if (
    !provider ||
    !values.model ||
    !(
      values.free ||
      [inputPrice, outputPrice, maxUsd].every((value) => value > 0)
    ) ||
    !(Number.isInteger(repeats) && repeats > 0)
  )
    throw new Error(usage);
  const apiKey = process.env[provider.key];
  if (!apiKey) throw new Error(`Set ${provider.key}.`);

  const cost = (input, output) =>
    (input * inputPrice + output * outputPrice) / 1_000_000;
  const totals = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  /** `stopped` says why no further call may be made. Reset `calls` at will. */
  const meter = {
    totals,
    versions: new Set(),
    stopped: undefined,
    refusal: undefined,
    calls: [],
  };

  /** Reads token use, which the application's provider boundary does not return. */
  async function meteredFetch(url, options) {
    const body = JSON.parse(options.body);
    // A token is at least one byte, so this is the most the call can cost.
    const worstCase = cost(
      Buffer.byteLength(options.body),
      body.max_output_tokens ?? body.generationConfig.maxOutputTokens,
    );
    if (meter.stopped || totals.costUsd + worstCase > maxUsd) {
      meter.stopped ??= 'spending limit';
      throw new Error('Spending limit reached');
    }
    totals.calls += 1;
    // Charge the worst case until the provider reports what was used.
    totals.costUsd += worstCase;
    const response = await fetch(url, options);
    const result = await response
      .clone()
      .json()
      .catch(() => ({}));
    if (response.status === 429) {
      meter.stopped = 'provider rate limit';
      meter.refusal = result.error?.message;
    } else if ([400, 401, 403, 404].includes(response.status)) {
      // A wrong key, name, or format fails every call the same way.
      meter.stopped = `provider refused the request (HTTP ${response.status})`;
      meter.refusal = result.error?.message;
    }
    const reported = result.usage ?? result.usageMetadata;
    if (reported) {
      const input = reported.input_tokens ?? reported.promptTokenCount ?? 0;
      const output =
        reported.output_tokens ??
        (reported.candidatesTokenCount ?? 0) +
          (reported.thoughtsTokenCount ?? 0);
      totals.inputTokens += input;
      totals.outputTokens += output;
      totals.costUsd += cost(input, output) - worstCase;
    }
    const version = result.modelVersion ?? result.model;
    if (version) meter.versions.add(version);
    return response;
  }

  const live = provider.create({
    apiKey,
    model: values.model,
    fetch: meteredFetch,
  });
  const model = {
    async complete(phase, input, signal) {
      const call = { phase, input };
      meter.calls.push(call);
      const startedAt = performance.now();
      try {
        return (call.proposal = await live.complete(phase, input, signal));
      } catch (error) {
        // An aborted call carries the number 20 as its code.
        call.error =
          error.name === 'AbortError'
            ? 'timeout'
            : (error.code ?? error.message);
        throw error;
      } finally {
        call.ms = performance.now() - startedAt;
      }
    },
  };
  return { model, meter, values, repeats, maxUsd };
}
