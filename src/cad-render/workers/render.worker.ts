import { parentPort, workerData } from 'worker_threads';
import { runTask } from '../providers/render-tasks';

try {
  parentPort.postMessage({ result: runTask(workerData) });
} catch (error) {
  parentPort.postMessage({ error: error?.message ?? String(error) });
}
