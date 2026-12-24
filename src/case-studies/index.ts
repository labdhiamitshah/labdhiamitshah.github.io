import { knowledgeAssistant } from "./knowledge-assistant";
import { lMart } from "./l-mart";
import { vibeReview } from "./vibereview";

export type Kind = "plain" | "ai" | "check" | "person" | "store" | "end";
type Node = [x: number, y: number, w: number, h: number, title: string, sub: string, kind: Kind];

/** One SVG. Each project has a wide one, and a stacked one for small screens. */
interface Drawing {
  box: string;
  nodes: Node[];
  panels: [x: number, y: number, w: number, h: number][];
  lines: string[]; // with an arrowhead
  joins: string[]; // without
  words: [x: number, y: number, text: string, style: "" | "head"][];
}

export interface CaseStudy {
  lede: string;
  wide: Drawing;
  tall: Drawing;
  alt: string;
  key: [style: "ai" | "check" | "person" | "panel-key", label: string][];
  /** Only for projects where a model calls tools. */
  toolCalling?: {
    steps: [title: string, sub: string, style: "ai" | "check" | "plain"][];
    tools: [purpose: string, names: string[]][];
  };
  /** A real piece of output, shown on the code it is about. */
  example?: {
    title: string;
    file: string;
    code: [line: number, text: string][];
    line: number;
    tag: string;
    comment: string;
  };
  features: [name: string, line: string][];
  tradeoffs: [chose: string, over: string, cost: string][];
  business: [name: string, line: string][];
  tested: string; // HTML
  fixed: string[];
}

/** Keyed by the entry id in src/content/work. */
export const caseStudies: Record<string, CaseStudy | undefined> = {
  "knowledge-assistant": knowledgeAssistant,
  "l-mart": lMart,
  vibereview: vibeReview,
};
