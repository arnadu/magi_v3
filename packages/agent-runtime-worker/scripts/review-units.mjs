#!/usr/bin/env node
// review-units.mjs — the reviewable units of TypeScript and JavaScript files, for Software Factory's code
// review: each top-level function, each function-valued top-level variable, each class member,
// with its 1-based first and last line and its branch count. Nested functions belong to the unit
// that contains them. Parses only (no type checking, no imports followed), so it needs nothing
// but the `typescript` package beside it.
//
//   node review-units.mjs <file>...      prints {"<file>": [units] | {"error": "..."}} as JSON
//
// In the mission image it lives in /opt/magi/review-units with its own copy of `typescript`,
// root-owned: agents run it, none can change it.
import { readFileSync } from "node:fs";
import ts from "typescript";

const BRANCHES = new Set([
	ts.SyntaxKind.IfStatement,
	ts.SyntaxKind.ConditionalExpression,
	ts.SyntaxKind.CaseClause,
	ts.SyntaxKind.ForStatement,
	ts.SyntaxKind.ForInStatement,
	ts.SyntaxKind.ForOfStatement,
	ts.SyntaxKind.WhileStatement,
	ts.SyntaxKind.DoStatement,
	ts.SyntaxKind.CatchClause,
]);
const LOGICAL = new Set([
	ts.SyntaxKind.AmpersandAmpersandToken,
	ts.SyntaxKind.BarBarToken,
	ts.SyntaxKind.QuestionQuestionToken,
]);

function branches(node) {
	let n = 0;
	const visit = (x) => {
		if (BRANCHES.has(x.kind)) n++;
		else if (ts.isBinaryExpression(x) && LOGICAL.has(x.operatorToken.kind)) n++;
		ts.forEachChild(x, visit);
	};
	visit(node);
	return n;
}

const isFunctionValue = (e) =>
	e && (ts.isArrowFunction(e) || ts.isFunctionExpression(e));

function nameOf(node, sf) {
	return node.name ? node.name.getText(sf) : "(anonymous)";
}

function isFunctionMember(m) {
	return (
		ts.isMethodDeclaration(m) ||
		ts.isConstructorDeclaration(m) ||
		ts.isGetAccessorDeclaration(m) ||
		ts.isSetAccessorDeclaration(m) ||
		(ts.isPropertyDeclaration(m) && isFunctionValue(m.initializer))
	);
}

function memberName(m, sf) {
	return ts.isConstructorDeclaration(m) ? "constructor" : nameOf(m, sf);
}

function isNamespaceBlock(stmt) {
	return (
		ts.isModuleDeclaration(stmt) && stmt.body && ts.isModuleBlock(stmt.body)
	);
}

function units(file) {
	const text = readFileSync(file, "utf8");
	const kind = /\.(m|c)?jsx?$/.test(file)
		? ts.ScriptKind.JS
		: file.endsWith(".tsx")
			? ts.ScriptKind.TSX
			: ts.ScriptKind.TS;
	const sf = ts.createSourceFile(
		file,
		text,
		ts.ScriptTarget.Latest,
		true,
		kind,
	);
	const out = [];
	const line = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
	const add = (name, unitKind, node) =>
		out.push({
			name,
			kind: unitKind,
			start: line(node.getStart(sf)),
			end: line(node.getEnd()),
			branches: branches(node),
		});
	const visitTop = (stmt, ns = "") => {
		if (ts.isFunctionDeclaration(stmt))
			add(ns + nameOf(stmt, sf), "function", stmt);
		else if (ts.isClassDeclaration(stmt)) {
			const cls = ns + nameOf(stmt, sf);
			for (const m of stmt.members.filter(isFunctionMember))
				add(`${cls}.${memberName(m, sf)}`, "method", m);
		} else if (ts.isVariableStatement(stmt)) {
			for (const d of stmt.declarationList.declarations)
				if (isFunctionValue(d.initializer))
					add(ns + d.name.getText(sf), "function", stmt);
		} else if (isNamespaceBlock(stmt)) {
			for (const s of stmt.body.statements)
				visitTop(s, `${ns}${nameOf(stmt, sf)}.`);
		}
	};
	for (const stmt of sf.statements) visitTop(stmt);
	return out;
}

const result = {};
for (const file of process.argv.slice(2)) {
	try {
		result[file] = units(file);
	} catch (e) {
		result[file] = { error: e instanceof Error ? e.message : String(e) };
	}
}
process.stdout.write(`${JSON.stringify(result)}\n`);
