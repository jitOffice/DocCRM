#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_DIR="${REPO_ROOT}/infra/docker"

if [[ ! -f "${COMPOSE_DIR}/.env" ]]; then
  echo "FAIL infra/docker/.env 不存在" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source "${COMPOSE_DIR}/.env"
set +a

cd "${COMPOSE_DIR}"
docker compose --env-file .env up -d

wait_healthy() {
  local name="$1"
  local deadline=$((SECONDS + 90))

  while (( SECONDS < deadline )); do
    local status
    status="$(docker inspect -f '{{.State.Health.Status}}' "${name}" 2>/dev/null || true)"
    if [[ "${status}" == "healthy" ]]; then
      return 0
    fi
    sleep 2
  done

  echo "FAIL ${name} 未在 90 秒内进入 healthy 状态" >&2
  return 1
}

wait_healthy doccrm-redis
wait_healthy doccrm-falkordb
echo "PASS 容器健康检查"

if docker exec doccrm-redis redis-cli PING 2>&1 | grep -q "NOAUTH"; then
  echo "PASS Redis 未认证访问被拒绝"
else
  echo "FAIL Redis 未认证访问未被拒绝" >&2
  exit 1
fi

if docker exec doccrm-falkordb redis-cli PING 2>&1 | grep -q "NOAUTH"; then
  echo "PASS FalkorDB 未认证访问被拒绝"
else
  echo "FAIL FalkorDB 未认证访问未被拒绝" >&2
  exit 1
fi

redis_ping="$(docker exec doccrm-redis sh -c 'REDISCLI_AUTH=$REDIS_PASSWORD redis-cli PING')"
[[ "${redis_ping}" == "PONG" ]]
echo "PASS Redis PING -> PONG"

falkor_ping="$(docker exec doccrm-falkordb sh -c 'REDISCLI_AUTH=$FALKORDB_PASSWORD redis-cli PING')"
[[ "${falkor_ping}" == "PONG" ]]
echo "PASS FalkorDB PING -> PONG"

docker exec doccrm-falkordb sh -c \
  'REDISCLI_AUTH=$FALKORDB_PASSWORD redis-cli GRAPH.QUERY doccrm_m0_verify "RETURN 1 AS one"' \
  | grep -q "one"
echo "PASS FalkorDB 基本 Cypher 查询"

KEY="doccrm:m0:verify:$(date +%s)"
VALUE="persist-$(date +%s)"
NODE_ID="node-$(date +%s)-$RANDOM"

docker exec doccrm-redis sh -c \
  "REDISCLI_AUTH=\$REDIS_PASSWORD redis-cli SET '${KEY}' '${VALUE}'" >/dev/null
docker exec doccrm-falkordb sh -c \
  "REDISCLI_AUTH=\$FALKORDB_PASSWORD redis-cli GRAPH.QUERY doccrm_m0_verify \"CREATE (:M0Verify {id: '${NODE_ID}'})\"" >/dev/null

docker compose restart redis falkordb >/dev/null
wait_healthy doccrm-redis
wait_healthy doccrm-falkordb

persisted_value="$(docker exec doccrm-redis sh -c \
  "REDISCLI_AUTH=\$REDIS_PASSWORD redis-cli GET '${KEY}'")"
[[ "${persisted_value}" == "${VALUE}" ]]
echo "PASS Redis 重启后数据持久化"

graph_value="$(docker exec doccrm-falkordb sh -c \
  "REDISCLI_AUTH=\$FALKORDB_PASSWORD redis-cli GRAPH.QUERY doccrm_m0_verify \"MATCH (n:M0Verify {id: '${NODE_ID}'}) RETURN n.id AS id\"")"
echo "${graph_value}" | grep -q "${NODE_ID}"
echo "PASS FalkorDB 重启后数据持久化"

docker exec doccrm-redis sh -c \
  "REDISCLI_AUTH=\$REDIS_PASSWORD redis-cli DEL '${KEY}'" >/dev/null
docker exec doccrm-falkordb sh -c \
  'REDISCLI_AUTH=$FALKORDB_PASSWORD redis-cli GRAPH.DELETE doccrm_m0_verify' >/dev/null || true

echo "PASS 验证数据已清理，命名卷保留"
