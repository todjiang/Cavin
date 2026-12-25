# Customizing Cavin for a domain

## Switch layouts

The toolbar opens on **Map**. Switch layouts while an entity is selected to
keep inspecting it. Search with `/` in any layout. The views share edits
and selections. Changing the layout or collapsing a branch never rewrites
saved positions, parentage, or relationships.

- **Network** starts at the selection or the most connected visible item.
  Use the plus and minus controls on each item to open or close branches.
  Arrows show direction. Dashes indicate suggestions. Select a neighbor and
  choose **Focus selection** to start there. Large neighborhoods open in
  batches controlled by `config.explorer.branchSize`.
- **Hierarchy** shows parents and children. Switch the source to
  **Directed relationships** for an outline of typed links. Each entity
  appears under its first reachable parent. Network shows the other links.
- **Timeline** orders items by a time field. Choose **Oldest first** to
  reverse the order. Undated items follow dated items in both directions.
  The designer supports **Year** fields. Code adapters can mark a field
  with `time: true` and use `timeFormat: 'timestamp'` for Unix milliseconds.

## Visual schema designer

Run `npm run dev` and choose **Schema designer**. The designer uses its own
workspace in browser storage, separate from the demo data. Start blank is
available while the workspace has no items.

1. Select a type to rename it or add text and number fields. Every item has a name.
2. Choose **＋ Relation** and set the source and target types. Enable strength
   to give this relation a numeric scale. Add text, number or yes/no properties.
3. Choose **Apply & open canvas**. Use **New item type** and **＋ new item**
   to create each endpoint. For the starter model, create a Service and a Team.
4. Select the Team, choose **＋ Relation**, and pick a Service. Enter an
   ownership share, a year and a primary owner flag. Choose **Connect**.
5. Choose **Edit relation** on either endpoint to update or clear the values.
   Higher strength makes individual edges thicker within the relation's scale.
   Strength does not affect how many hops a path takes.

**Edit schema** reopens the saved model. Renaming fields keeps their internal
IDs. If an edit invalidates existing values, change the affected data first.
The designer saves one workspace per browser origin. JSON-LD export includes
typed facts only. It omits the schema, custom attributes and edge details.

For a code-defined adapter, declare optional annotations on an ontology relation.

```ts
const ownership = {
  id: 'owns', iri: 'ex:owns', label: 'Owns', domain: 'team', range: 'service',
  strength: { label: 'Ownership share', min: 0, max: 100 },
  properties: [{ key: 'primary', label: 'Primary owner', kind: 'boolean' as const }],
}

applyCommand(world, {
  type: 'connect', from: teamId, to: serviceId, predicate: ownership.id,
  details: { strength: 75, properties: { primary: true } },
}, adapter)
```

The `updateEdge` command accepts an edge ID and replaces the entire
`details` object. Pass `{}` to clear annotations. The core checks finite
numbers, inclusive strength bounds, declared property keys and value types.

## Example datasets

Run `npm run dev:tasks` and open the URL Vite prints. Append `?domain=project` or
`?domain=game`. The default route still shows flat tasks. These demos keep edits
in memory until reload. Run `npm run dev:sanguo` for the historical dataset.

Search for **Checkout** and expand **Relationship levels**. Orders is one link
away, Inventory is two, and Warehouse is three. Select Warehouse and switch to
**Direct consumers** to trace the reverse path. In the game demo, search for
**Vale** and choose **Mentors**.

## Choose what a level means

| Domain question | Cavin representation |
| --- | --- |
| Where should the entity appear on the map? | `groupPath`, such as region and faction |
| Which single entity contains this one? | `parentId`, for a tree with subtree moves and deletion |
| What kind of entity is this? | `typeOf` and ontology classes, with optional superclass |
| Who depends on whom? | A directed edge with a predicate and valid endpoint types |
| How many links away is it? | A relationship view, calculated from the selected entity |
| What level is a character? | A numeric attribute, independent of distance |

Keep independent lifecycles on separate nodes. A service that uses another
service should reference it through a dependency edge. Deleting a service
then removes the incident links without deleting its consumers.

## Add a view

Start with [the demo configurations](../examples/flat-tasks/src/domains.ts).
For a single entity class, supply a noun, numeric field label, predicate,
display verb, level headings, and seed records. The demo creates a chain
for illustration. For real data use stable IDs independent of display names
and supply your own `initialNodes` and `initialEdges` to `CavinCanvas`.
For mixed types, declare classes, relation domains and ranges in
`adapter.ontology`, and resolve each entity's class with `adapter.typeOf`.
See [Sanguo](../examples/sanguo/src/ontology.ts) for subclass validation.

```ts
import { relationshipLevels, type RelationshipView } from '@cavin/core'

const impact: RelationshipView = {
  label: 'Affected services',
  direction: 'incoming',
  predicates: ['dependsOn'],
  levels: ['Direct consumers', 'Indirect consumers'],
}

// Set relationshipViews: [impact] on the adapter for the React panel.
// The same query works in a headless application.
const layers = relationshipLevels(world, serviceId, impact.levels.length, impact)
```

Each heading adds one hop. Each result contains the entity ID, predecessor
(`via`) and final edge. Follow predecessors back to the start to recover a
shortest path. Ties use the first path in edge order. The start is excluded,
cycles terminate, and empty trailing levels are omitted. Traversal uses the
world's adjacency index and does not write inferred facts to storage.

By default traversal follows confirmed links in both directions. Untyped
associations always work both ways. A predicate list excludes untyped links.
Set `includeSuggestions: true` to allow machine suggestions, which are currently
untyped. A suggested hop can affect all later levels. Tree parents and spatial
groups are excluded. For large graphs, start with a narrow predicate list
and a short set of headings, since the panel lists every reachable match.
