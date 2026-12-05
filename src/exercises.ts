import data from "./exercises.json";

export interface Exercise {
  name: string;
  dir: string;
  test: boolean;
  strictClippy: boolean;
  skipCheckUnsolved: boolean;
  hint: string;
  source: string;
  solution: string | null;
  inputFiles: Record<string, string>;
}

export const exercises = data.exercises as Exercise[];
export const chapters: Record<string, string | null> = data.chapters;
export const welcome: string = data.welcome;
export const finalMessage: string = data.final;

/** "01_variables" → "Variables" */
export function chapterTitle(dir: string): string {
  if (!dir) return "Other";
  const name = dir.replace(/^\d+_/, "").replace(/_/g, " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}
