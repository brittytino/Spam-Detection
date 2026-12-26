# Training the word model

Put these in one folder. None of the messages are included in this repository, only the learned weights.

| Path in the folder | Source |
| :--- | :--- |
| `sms.tsv` | SMS Spam Collection (Almeida and Hidalgo), as tab-separated label and text |
| `enron/enron_spam_data.csv` | Enron-Spam (Metsis et al.), CSV from [MWiechmann/enron_spam_data](https://github.com/MWiechmann/enron_spam_data) |
| `sa/package/data/` | SpamAssassin public corpus, from the npm package `@stdlib/datasets-spam-assassin` |

```bash
node training/train.ts <folder>            # writes src/engine/model.json (about 30 seconds)
node training/evaluate.ts <folder> 30156   # writes src/engine/metrics.json
```

Repeated messages are removed before splitting 80/10/10 into training, validation and test sets. A word is only used if it appears in at least two of the three sources, so the model can't lean on Enron staff names or mailing-list footers.

Retrain whenever `src/engine/tokenize.ts` changes.
