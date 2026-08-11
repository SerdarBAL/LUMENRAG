import type { Citation, Passage } from "@lumen/shared";

/**
 * One exchange in the thread.
 *
 * `status` is a state machine rather than a set of booleans, because the states are
 * genuinely exclusive: a turn cannot be both retrieving and finished. Booleans would allow
 * combinations that mean nothing and would each have to be ruled out by hand.
 */
export interface Turn {
  id: string;
  question: string;
  status: "retrieving" | "streaming" | "done" | "error";
  passages: Passage[];
  /** False when retrieval found nothing above the confidence threshold. */
  covered: boolean;
  answer: string;
  answered: boolean;
  citations: Citation[];
  error?: string;
  latencyMs?: number;
}
