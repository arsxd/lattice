import { alignJson } from "./alignedJson";
import { prepareReview } from "./reviewFormat";

self.onmessage = ({
  data,
}: MessageEvent<{ before: string; after: string; alignKeys?: boolean }>) => {
  try {
    self.postMessage(
      (data.alignKeys ? alignJson : prepareReview)(data.before, data.after),
    );
  } catch {
    self.postMessage(null);
  }
};
