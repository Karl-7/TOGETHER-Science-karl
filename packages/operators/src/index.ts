/**
 * @together/operators: the vetted, versioned analysis operators that experiment packages reference by
 * name. Packages carry no code, so these operators are the only computation an experiment can ask for.
 */
export * from './types.js';
export { OPERATORS, OPERATOR_IDS, runOperator, checkOperator, describeOperators, type OperatorCheck } from './registry.js';
export {
  parseExpression, evaluateAst, evaluate, expressionSymbols, ExpressionError, FUNCTIONS, CONSTANTS, RESERVED_NAMES,
  isFunctionName, isConstantName, type Ast,
} from './expression.js';
export { crossings } from './ops/events.js';
export { derivative3 } from './ops/signal.js';
