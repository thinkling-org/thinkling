import { t } from './i18n.ts'

const rows = Array.from({ length: 36 }, (_, i) => {
  const area = 28 + (i * 17) % 91
  const rooms = Math.max(1, Math.round(area / 24) + i % 3 - 1)
  const year = 1975 + (i * 7) % 48
  const price = area * 6800 + rooms * 9900 + (year - 1975) * 3100 + (i % 5 - 2) * 11000
  return [area, rooms, year, price].join(',')
})

export const ML_STARTER = {
  run: '',
  localize: (content: string) => content,
  practice: () => ({
    title: t('Practice with a CSV dataset'),
    description: t('Inspect housing.csv, then run train.py. Change TEST_SIZE or EPOCHS and compare the training and validation loss.'),
  }),
  files: [
    { path: 'housing.csv', content: ['area,rooms,year,price', ...rows].join('\n') + '\n' },
    {
      path: 'train.py',
      content: `import pandas as pd
import thinkling
from sklearn.linear_model import SGDRegressor
from sklearn.metrics import mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

TEST_SIZE = 0.25
EPOCHS = 30


def main():
    data = pd.read_csv("housing.csv")
    thinkling.show(data.head(8), "housing.head(8)")
    features = data[["area", "rooms", "year"]]
    target = data["price"] / 100_000
    X_train, X_val, y_train, y_val = train_test_split(
        features, target, test_size=TEST_SIZE, random_state=42
    )

    scaler = StandardScaler().fit(X_train)
    X_train = scaler.transform(X_train)
    X_val = scaler.transform(X_val)
    model = SGDRegressor(learning_rate="constant", eta0=0.03, random_state=42)

    for epoch in range(1, EPOCHS + 1):
        model.partial_fit(X_train, y_train)
        loss = mean_squared_error(y_train, model.predict(X_train))
        val_loss = mean_squared_error(y_val, model.predict(X_val))
        thinkling.log(epoch=epoch, loss=loss, val_loss=val_loss)

    thinkling.report(r2=r2_score(y_val, model.predict(X_val)))


if __name__ == "__main__":
    main()
`,
    },
  ],
}
