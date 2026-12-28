# FITVERSE

A fitness platform that starts in Pakistan and is built to expand: gym discovery, a multi-gym pass, workout tracking, nutrition and a territory game.

| Folder | Holds |
|---|---|
| [`prototype`](prototype) | Interactive design prototype, using sample data |
| [`backend`](backend) | API and database. Setup is in its [README](backend/README.md) |
| [`docs`](docs) | [Architecture](docs/architecture.md), [database](docs/schema.md) and [roadmap](docs/roadmap.md) |
| [`brand`](brand) | Logo |
| [`tools`](tools) | Small development scripts |

To see the prototype, run this and open http://localhost:4173:

```
node tools/serve.mjs prototype 4173
```

The gyms, people, prices and offers in the prototype and sample data are invented. Payments are simulated. The [roadmap](docs/roadmap.md) lists what is finished and what is not.

Map data in the prototype is © OpenStreetMap contributors, under the ODbL. Food values are from USDA FoodData Central.
