import {
  Kind,
  parse,
  type FieldNode,
  type OperationDefinitionNode,
  type SelectionNode,
} from "graphql";

function fieldsOf(selections: readonly SelectionNode[]): FieldNode[] {
  return selections.filter((selection): selection is FieldNode => selection.kind === Kind.FIELD);
}

/**
 * The names a GraphQL document selects directly under `path`: field names from the operation's top
 * level down (no `path` is the top level itself). A spec pins a lean document's selection with this
 * rather than with a regex on its text, so a field added anywhere in that selection fails it. A
 * field is named by its schema name, not its alias.
 */
export function selectedUnder(document: string, ...path: string[]): string[] {
  const operation = parse(document).definitions[0] as OperationDefinitionNode;
  let fields = fieldsOf(operation.selectionSet.selections);
  for (const name of path) {
    const child = fields.find((field) => field.name.value === name);
    if (!child?.selectionSet) {
      throw new Error(`The document selects no field set under "${path.join(" > ")}"`);
    }
    fields = fieldsOf(child.selectionSet.selections);
  }
  return fields.map((field) => field.name.value);
}
