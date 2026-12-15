import { RelationshipMenuItemValue } from "../model/menu";

/** The five answers, in order, with what each means and its number key (as in the editor, src/keyboard.ts). */
export const ANSWER_CHOICES: {
  value: RelationshipMenuItemValue;
  label: string;
  meaning: string;
  key: string;
}[] = [
  { value: "must-have", label: "Must have", meaning: "I need this to be happy.", key: "1" },
  { value: "like-to-have", label: "Like to have", meaning: "I'd enjoy this.", key: "2" },
  { value: "maybe", label: "Maybe", meaning: "Open to talking about it.", key: "3" },
  { value: "soft-no", label: "Soft no", meaning: "Not something I want, but not a line I'd draw.", key: "4" },
  { value: "off-limits", label: "Off limits", meaning: "Not for me.", key: "5" },
];
