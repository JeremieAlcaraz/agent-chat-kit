import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ConsumerContractError, MAX_DOCUMENT_BYTES, parseContract } from './lib/consumer-contract.mjs';

export async function readContractFile(path) {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_DOCUMENT_BYTES) throw new ConsumerContractError('UNSAFE_DOCUMENT_FILE');
    // Bound the read even if the file grows after fstat; never follow a final symlink.
    const buffer = Buffer.alloc(MAX_DOCUMENT_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_DOCUMENT_BYTES) throw new ConsumerContractError('DOCUMENT_LIMIT');
    let input;
    try { input = JSON.parse(buffer.subarray(0, length).toString('utf8')); }
    catch { throw new ConsumerContractError('INVALID_JSON_DOCUMENT'); }
    return parseContract(input);
  } catch (error) {
    if (error instanceof ConsumerContractError) throw error;
    throw new ConsumerContractError('DOCUMENT_FILE_UNREADABLE');
  } finally { await handle?.close(); }
}

const fixtureFiles = [
  'mimihome.consumer.json', 'mimijob.consumer.json', 'mimirelation.consumer.json',
  'mimibook.consumer.json', 'authority.example.json', 'snapshot.example.json',
];
export async function main(args, { output = console.log } = {}) {
  try {
    if (args.length === 0) {
      for (const name of fixtureFiles) await readContractFile(fileURLToPath(new URL('../test/fixtures/consumer-contract/' + name, import.meta.url)));
      output(JSON.stringify({ valid: true, examples: fixtureFiles.length, mode: 'offline-validation', activation: false }));
      return 0;
    }
    if (args.length !== 2 || args[0] !== '--file' || !args[1] || args[1].startsWith('--'))
      throw new ConsumerContractError('USAGE_CONSUMER_CONTRACT');
    const document = await readContractFile(args[1]);
    // No input, raw path, schema error, unknown key or credential echoed.
    output(JSON.stringify({ valid: true, kind: document.kind, schemaVersion: document.schemaVersion, mode: 'offline-validation', activation: false }));
    return 0;
  } catch (error) {
    output(JSON.stringify({ valid: false, code: error instanceof ConsumerContractError ? error.code : 'CONTRACT_CHECK_FAILED', activation: false }));
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
