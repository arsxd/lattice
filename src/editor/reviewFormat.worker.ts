import { alignJson, copyRegion, type CopyRegion } from "./alignedJson";
import { prepareReview } from "./reviewFormat";

self.onmessage = ({
  data,
}: MessageEvent<{
  before: string;
  after: string;
  alignKeys?: boolean;
  copy?: CopyRegion;
}>) => {
  try {
    if (data.copy) {
      self.postMessage(copyRegion(data.before, data.after, data.copy));
      return;
    }
    self.postMessage(
      (data.alignKeys ? alignJson : prepareReview)(data.before, data.after),
    );
  } catch {
    self.postMessage(null);
  }
};
