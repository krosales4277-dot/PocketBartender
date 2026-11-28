// Example 1: parse real records exactly as the data comes (trailing spaces, "Juice of 1/2", duplicate Lemon,
// counts, null measures, unreliable strIBA). Run: node 01-parse-recipes.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lines, toMl, isIBA, type Raw } from "./recipe.ts";

const { drinks } = JSON.parse(readFileSync(new URL("./fixtures/drinks.json", import.meta.url), "utf8")) as { drinks: Raw[] };
const [margarita, daiquiri, whiskeySour] = drinks;

assert.equal(toMl("1 1/2 oz ", "Tequila"), 45);
assert.equal(toMl("1/2 tsp ", "Powdered sugar"), 2.5);
assert.equal(toMl("Juice of 1/2 ", "Lime juice"), 15);
assert.equal(toMl("1/2 slice ", "Lemon"), null, "a slice is not a volume");
assert.equal(toMl(null, "Salt"), null);

assert.deepEqual(lines(margarita).map(l => [l.name, l.ml, l.role, l.required]), [
  ["Tequila", 45, "spirit", true], ["Triple sec", 15, "liqueur", true], ["Lime juice", 30, "citrus", true], ["Salt", null, "rim", false]]);
assert.deepEqual(lines(daiquiri).map(l => [l.name, l.ml, l.role]), [["Light rum", 45, "spirit"], ["Lime juice", 15, "citrus"], ["Powdered sugar", 5, "sweet"]]);
assert.deepEqual(lines(whiskeySour).map(l => [l.name, l.role, l.required]), [
  ["Blended whiskey", "spirit", true], ["Lemon juice", "citrus", true], ["Powdered sugar", "sweet", true], ["Cherry", "garnish", false], ["Lemon", "garnish", false]]);

assert.equal(isIBA(daiquiri), true, "tag IBA counts even though strIBA is null");
assert.equal(daiquiri.strIBA, null);
assert.equal(isIBA(whiskeySour), true);
console.log("PASS 01-parse-recipes: 3 real records parsed; juice-of, duplicates, garnishes and IBA quirk handled");
