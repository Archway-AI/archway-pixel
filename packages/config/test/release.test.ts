import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("offers each release individually and publishes all in dependency order", () => {
  const workflow = readFileSync("../../.github/workflows/release.yml", "utf8");
  const options = workflow.match(/options:\s*((?:- [\w-]+\s*)+)/)?.[1];
  expect(options?.trim().slice(2).split(/\s+- /)).toEqual(["pixel", "cmp", "pixel-config", "all"]);

  const input = '"${{ inputs.package }}"';
  const publish = (choice: string, dir: string) =>
    `if [ ${input} = "${choice}" ] || [ ${input} = "all" ]; then publish_one packages/${dir} fi`;
  expect(workflow.replace(/\s+/g, " ")).toContain([
    publish("pixel", "pixel"),
    publish("cmp", "cmp"),
    publish("pixel-config", "config"),
  ].join(" "));
});
