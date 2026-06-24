#!/bin/zsh

set -u

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
URL="http://127.0.0.1:5173"

cd "$PROJECT_DIR" || exit 1
clear

echo ""
echo "Registration desk"
echo "================="
echo ""

if ! command -v npm >/dev/null 2>&1; then
  echo "Ошибка: Node.js и npm не найдены."
  echo "Установите Node.js, затем запустите этот файл снова."
  echo ""
  read -k 1 "?Нажмите любую клавишу, чтобы закрыть окно..."
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "Первый запуск: устанавливаю зависимости..."
  echo "Для этого шага нужен интернет."
  echo ""
  if ! npm install; then
    echo ""
    echo "Не удалось установить зависимости. Проверьте интернет-соединение."
    read -k 1 "?Нажмите любую клавишу, чтобы закрыть окно..."
    exit 1
  fi
fi

echo "Запускаю сервис: $URL"
echo "Не закрывайте это окно во время регистрации."
echo "Для остановки нажмите Control+C."
echo ""

npm run dev -- --port 5173 --strictPort &
SERVER_PID=$!

cleanup() {
  kill "$SERVER_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

for attempt in {1..40}; do
  if curl --fail --silent "$URL" >/dev/null 2>&1; then
    open -a "Google Chrome" "$URL"
    wait "$SERVER_PID"
    exit $?
  fi
  sleep 0.25
done

echo ""
echo "Сервис не запустился. Возможно, порт 5173 уже занят."
cleanup
read -k 1 "?Нажмите любую клавишу, чтобы закрыть окно..."
exit 1
