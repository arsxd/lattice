import { prepareReview } from "./reviewFormat";

self.onmessage = ({
  data,
}: MessageEvent<{ before: string; after: string }>) => {
  try {
    self.postMessage(prepareReview(data.before, data.after));
  } catch {
    self.postMessage(null);
  }
};
