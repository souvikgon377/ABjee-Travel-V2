import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { QueueService } from './QueueService';

describe('QueueService.processNext', () => {
  it('returns true when a local queue job is processed', async () => {
    const processor = mock.fn(async () => undefined);
    const processOneLocalJobFn = mock.fn(async () => true);

    const result = await QueueService.processNext(processor, {
      getRedisFn: () => null,
      processOneLocalJobFn,
    });

    assert.equal(result, true);
    assert.equal(processOneLocalJobFn.mock.callCount(), 1);
  });
});
