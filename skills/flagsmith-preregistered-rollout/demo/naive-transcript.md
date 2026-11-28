# The same job without the skill: plain CLI calls, full JSON

Run by the same script (`run-demo.sh`), not an agent: same instance, same steps, flag
`agent_routing_naive` and metrics `naive_task_cost` / `naive_task_solved` on the same events,
calling the CLI without `--jq`, which is what an agent doing the job that way would read.
`$ENV` holds the environment key (shown as `<env>` in outputs). Writing the
pre-registration and the receipt by hand is counted from the skill's own files.

### 1. Inspect: context

```console
$ flagsmith config --json
{
  "configPath": {
    "value": "/home/ubuntu/skill-demo/selfhost/.state/flagsmith.json",
    "source": "env"
  },
  "project": {
    "value": 1,
    "name": "forkbill-selfhost-demo",
    "source": "config"
  },
  "organisation": {
    "value": null,
    "source": "default"
  },
  "environment": {
    "value": "<env>",
    "name": "Demo",
    "source": "config"
  },
  "apiUrl": {
    "value": "http://localhost:8047",
    "source": "env"
  },
  "sdkApiUrl": {
    "value": "http://localhost:8047",
    "source": "default"
  }
}
```

exit 0

### 1. Inspect: auth

```console
$ flagsmith auth status --json
{
  "apiUrl": "http://localhost:8047",
  "kind": "master",
  "organisations": [
    {
      "id": 1,
      "uuid": "67e302a9-9129-46b1-a43c-c500a1eaec0f",
      "name": "Fork in the Bill (self-hosted demo)",
      "created_date": "2026-11-28T21:11:18.780744Z",
      "webhook_notification_email": null,
      "num_seats": 1,
      "subscription": {
        "id": 1,
        "has_active_billing_periods": false,
        "current_billing_period": null,
        "deleted_at": null,
        "uuid": "740b7db9-4a20-4e7f-bd95-2cffad2025bd",
        "subscription_id": null,
        "subscription_date": null,
        "plan": "free",
        "max_seats": 1,
        "max_api_calls": 50000,
        "cancellation_date": null,
        "customer_id": null,
        "billing_status": null,
        "payment_method": null,
        "notes": null
      },
      "role": "ADMIN",
      "persist_trait_data": true,
      "block_access_to_admin": false,
      "stop_serving_flags": false,
      "api_limit_restriction_enabled": false,
      "api_limit_grace_period_used": false,
      "overage_billing_eligible": false,
      "restrict_project_create_to_admin": false,
      "force_2fa": false
    }
  ],
  "credentialSource": "$FLAGSMITH_API_KEY_localhost_8047"
}
```

exit 0

### 1. Inspect: warehouse

```console
$ flagsmith api api/v1/environments/$ENV/warehouse-connections/
[{"id":1,"warehouse_type":"postgres","status":"connected","status_detail":null,"name":"Flagsmith database - Demo","config":{"source":"flagsmith_database"},"created_at":"2026-11-28T21:11:22.856623Z","total_events_received":886,"unique_events_count":5,"last_event_received_at":"2026-11-28T21:11:47.972000+00:00"}]
```

exit 0

### 1. Inspect: flag

```console
$ flagsmith flag get agent_routing_naive --json
Error: feature "agent_routing_naive" not found in Demo (<env>)
Run `flagsmith flag list` to see the flags in this environment.
```

exit 1

### 1. Inspect: experiments

```console
$ flagsmith api api/v1/environments/$ENV/experiments/
{"count":1,"next":null,"previous":null,"results":[{"id":1,"feature":{"id":1,"name":"agent_routing","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":1,"uuid":"89a8ec61-fe6f-4617-bd70-69f6fabcb256","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":100.0,"key":"lanes_v1"}]},"name":"lanes_v1 delegate routing vs control (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered with its decision rule: prereg.md sha256 ea872412eb949c140008a115fc7996eaaeb5fe8d9151163e6aae792fc18855a7","status":"completed","metrics":[{"id":1,"metric":1,"metric_name":"task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T21:11:34.035988Z"},{"id":2,"metric":2,"metric_name":"task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T21:11:34.036014Z"}],"created_at":"2026-11-28T21:11:33.878397Z","updated_at":"2026-11-28T21:11:57.950107Z","started_at":"2026-11-28T21:11:34.392147Z","ended_at":"2026-11-28T21:11:57.863985Z","rollout_decision":"variant","rollout_variant":1}],"status_counts":{"created":0,"running":0,"paused":0,"completed":1}}
```

exit 0

### 2. Create the flag

```console
$ flagsmith feature create agent_routing_naive --value "$(cat config/control.json)" --enabled --json
{
  "id": 2,
  "name": "agent_routing_naive",
  "type": "standard",
  "default_value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
  "enabled": true
}
✓ Created feature agent_routing_naive (2)
```

exit 0

### 2. Add the keyed variant

```console
$ flagsmith feature variant add agent_routing_naive --key lanes_v1 --value "$(cat config/lanes_v1.json)" --weight 0 --json
✓ Added variant {"policy":"lanes_v1","schema":1,"main":{"model":"claude-sonnet-5-5","max_tokens":8000,"cache":true,"effort":"medium"},"delegate":{"model":"claude-haiku-5-5","max_tokens":2048,"max_context_tokens":24000,"effort":"low"},"caps":{"turns":40,"usd_per_task":0.60,"seconds":1200},"prompt_variant":"delegate_v1"} (2) to agent_routing_naive
```

exit 0

### 2. Read the flag and variant ids

```console
$ flagsmith feature get agent_routing_naive --json
{
  "id": 2,
  "name": "agent_routing_naive",
  "type": "multivariate",
  "default_value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
  "enabled": true,
  "variants": [
    {
      "id": 2,
      "value": "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
      "weight": 0,
      "key": "lanes_v1"
    }
  ]
}
```

exit 0

### 2. List metrics

```console
$ flagsmith api api/v1/environments/$ENV/experiment-metrics/
{"count":2,"next":null,"previous":null,"results":[{"id":1,"name":"task_cost","description":"","aggregation":"mean","direction":"down","definition":{"event":"task_cost","version":1},"experiments":[{"id":1,"name":"lanes_v1 delegate routing vs control (simulated traffic)","status":"completed"}],"created_at":"2026-11-28T21:11:27.869543Z","updated_at":"2026-11-28T21:11:27.869556Z"},{"id":2,"name":"task_solved","description":"","aggregation":"occurrence","direction":"up","definition":{"event":"task_solved","version":1},"experiments":[{"id":1,"name":"lanes_v1 delegate routing vs control (simulated traffic)","status":"completed"}],"created_at":"2026-11-28T21:11:28.092825Z","updated_at":"2026-11-28T21:11:28.092841Z"}]}
```

exit 0

### 2. Create metric naive_task_cost

```console
$ flagsmith api api/v1/environments/$ENV/experiment-metrics/ -X POST --input - <<'J'
{"name": "naive_task_cost", "description": "", "aggregation": "mean", "direction": "down", "definition": {"version": 1, "event": "task_cost"}}
J
{"id":3,"name":"naive_task_cost","description":"","aggregation":"mean","direction":"down","definition":{"version":1,"event":"task_cost"},"experiments":[],"created_at":"2026-11-28T21:12:06.172276Z","updated_at":"2026-11-28T21:12:06.172290Z"}
```

exit 0

### 2. Create metric naive_task_solved

```console
$ flagsmith api api/v1/environments/$ENV/experiment-metrics/ -X POST --input - <<'J'
{"name": "naive_task_solved", "description": "", "aggregation": "occurrence", "direction": "up", "definition": {"version": 1, "event": "task_solved"}}
J
{"id":4,"name":"naive_task_solved","description":"","aggregation":"occurrence","direction":"up","definition":{"version":1,"event":"task_solved"},"experiments":[],"created_at":"2026-11-28T21:12:06.417158Z","updated_at":"2026-11-28T21:12:06.417169Z"}
```

exit 0

### 3. Pre-register: hash and tag

```console
$ sha256sum prereg-naive.md && git add prereg-naive.md && git commit -q -m 'Pre-register agent_routing_naive' && git tag prereg-naive && git log --oneline -1
73d86fd4e2427936d6337a309ff559f63f4c88ebafc985a6cf7cb583cac8ec8d  prereg-naive.md
4f8ed03 Pre-register agent_routing_naive
```

exit 0

### 4. Create the experiment

```console
$ flagsmith api api/v1/environments/$ENV/experiments/ -X POST --input - <<'J'
{
  "feature": 2,
  "name": "naive run (simulated traffic)",
  "hypothesis": "Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 73d86fd4e2427936d6337a309ff559f63f4c88ebafc985a6cf7cb583cac8ec8d",
  "metrics": [
    {
      "metric": 3,
      "expected_direction": "decrease"
    },
    {
      "metric": 4,
      "expected_direction": "not_decrease"
    }
  ],
  "experiment_rollout": {
    "enabled": true,
    "rollout_percentage": 100,
    "feature_state_value": {
      "type": "string",
      "value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}"
    },
    "multivariate_feature_state_values": [
      {
        "multivariate_feature_option": 2,
        "percentage_allocation": 50
      }
    ]
  }
}
J
{"id":2,"feature":2,"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 73d86fd4e2427936d6337a309ff559f63f4c88ebafc985a6cf7cb583cac8ec8d","status":"created","created_at":"2026-11-28T21:12:06.754148Z","updated_at":"2026-11-28T21:12:06.763083Z","started_at":null,"ended_at":null,"rollout_decision":null,"rollout_variant":null}
```

exit 0

### 4. Start the experiment

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/start/ -X POST
{"id":2,"feature":{"id":2,"name":"agent_routing_naive","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":2,"uuid":"914cb03e-499c-4554-9585-9a5efaa66468","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":0.0,"key":"lanes_v1"}]},"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 73d86fd4e2427936d6337a309ff559f63f4c88ebafc985a6cf7cb583cac8ec8d","status":"running","metrics":[{"id":3,"metric":3,"metric_name":"naive_task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T21:12:06.754833Z"},{"id":4,"metric":4,"metric_name":"naive_task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T21:12:06.754849Z"}],"created_at":"2026-11-28T21:12:06.754148Z","updated_at":"2026-11-28T21:12:07.089294Z","started_at":"2026-11-28T21:12:07.087340Z","ended_at":null,"rollout_decision":null,"rollout_variant":null}
```

exit 0

**Simulated traffic (not part of the skill, not counted):** `forkbill demo --n 200 --prefix naive --flag agent_routing_naive` plays 200 identities through the Flagsmith Python SDK. No model is called.

Simulator summary (its own arithmetic): `{"control":{"n":88,"cost_mean":0.5255,"solve_rate":0.2841},"lanes_v1":{"n":112,"cost_mean":0.3393,"solve_rate":0.5536}}`

### 5. Refresh exposures

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/exposures/refresh/ -X POST
```

exit 0

### 5. Refresh results

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/results/refresh/ -X POST
```

exit 0

### 5. Read the results

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/results/
{"results":{"as_of":"2026-11-28T21:12:20.920373Z","last_error_at":null,"refresh_requested_at":"2026-11-28T21:12:20.836700Z","payload":{"metrics":[{"variants":{"control":{"n":88,"sum":46.24806900000001,"sum_squares":26.254999774337},"lanes_v1":{"n":112,"sum":38.00340200000001,"sum_squares":15.081296683956001}},"inference":{"lanes_v1":{"lift":-0.35435540331115534,"ci_low":-0.4169817849976988,"ci_high":-0.2917290216246119,"chance_to_win":1.0}},"metric_id":3,"conversions_timeseries":null},{"variants":{"control":{"n":88,"sum":25.0,"sum_squares":25.0},"lanes_v1":{"n":112,"sum":62.0,"sum_squares":62.0}},"inference":{"lanes_v1":{"lift":0.9485714285714285,"ci_low":0.22162289407004532,"ci_high":1.6755199630728117,"chance_to_win":0.9947285170153595}},"metric_id":4,"conversions_timeseries":{"points":[{"bucket":"2026-11-28T21:00:00+00:00","converted_identities":{"control":25,"lanes_v1":62}}],"granularity":"hour"}}],"srm_p_value":null,"exposures_timeseries":{"points":[{"bucket":"2026-11-28T21:00:00+00:00","new_identities":{"control":88,"lanes_v1":112}}],"granularity":"hour"}},"is_final":false}}
```

exit 0

### 5. Read the experiment

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/
{"id":2,"feature":{"id":2,"name":"agent_routing_naive","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":2,"uuid":"914cb03e-499c-4554-9585-9a5efaa66468","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":0.0,"key":"lanes_v1"}]},"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 73d86fd4e2427936d6337a309ff559f63f4c88ebafc985a6cf7cb583cac8ec8d","status":"running","metrics":[{"id":3,"metric":3,"metric_name":"naive_task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T21:12:06.754833Z"},{"id":4,"metric":4,"metric_name":"naive_task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T21:12:06.754849Z"}],"experiment_rollout":{"enabled":true,"rollout_percentage":100.0,"feature_state_value":{"type":"string","value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}"},"multivariate_feature_state_values":[{"multivariate_feature_option":2,"percentage_allocation":50.0}],"audience":{"match":"any","segments":[]}},"created_at":"2026-11-28T21:12:06.754148Z","updated_at":"2026-11-28T21:12:07.089294Z","started_at":"2026-11-28T21:12:07.087340Z","ended_at":null,"rollout_decision":null,"rollout_variant":null}
```

exit 0

### 7. End with the rollout decision

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/complete/ -X POST -F rollout_decision=variant -F rollout_variant=2
{"id":2,"feature":{"id":2,"name":"agent_routing_naive","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":2,"uuid":"914cb03e-499c-4554-9585-9a5efaa66468","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":100.0,"key":"lanes_v1"}]},"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 73d86fd4e2427936d6337a309ff559f63f4c88ebafc985a6cf7cb583cac8ec8d","status":"completed","metrics":[{"id":3,"metric":3,"metric_name":"naive_task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T21:12:06.754833Z"},{"id":4,"metric":4,"metric_name":"naive_task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T21:12:06.754849Z"}],"created_at":"2026-11-28T21:12:06.754148Z","updated_at":"2026-11-28T21:12:21.918914Z","started_at":"2026-11-28T21:12:07.087340Z","ended_at":"2026-11-28T21:12:21.820548Z","rollout_decision":"variant","rollout_variant":2}
```

exit 0

### 7. Verify: the flag

```console
$ flagsmith flag get agent_routing_naive --json
{
  "feature": "agent_routing_naive",
  "type": "multivariate",
  "description": "",
  "enabled": true,
  "value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new",
  "variants": [
    {
      "id": 2,
      "value": "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
      "weight": 100,
      "key": "lanes_v1"
    }
  ]
}
```

exit 0

### 7. Verify: a fresh identity

```console
$ flagsmith evaluate agent_routing_naive --identity verify-naive-1 --json
{
  "name": "agent_routing_naive",
  "enabled": true,
  "value": "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
  "reason": "SPLIT; weight=100.0",
  "variant": "lanes_v1"
}
```

exit 0

### 10. Cleanup: find the flag's reads

```console
$ git grep -n -F -e agent_routing_naive -- . ':(exclude).agents' ':(exclude)experiments' ':(exclude)prereg-naive.md'
```

exit 1

### 10. Cleanup: archive the flag

```console
$ flagsmith feature update agent_routing_naive --archive --json
{
  "id": 2,
  "name": "agent_routing_naive",
  "type": "multivariate",
  "default_value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
  "enabled": true,
  "variants": [
    {
      "id": 2,
      "value": "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
      "weight": 0,
      "key": "lanes_v1"
    }
  ]
}
✓ Updated feature agent_routing_naive (2)
```

exit 0

### 10. Cleanup: check it is archived

```console
$ flagsmith feature list --include-archived --json
[
  {
    "id": 1,
    "name": "agent_routing",
    "description": "Experiment flag; control is the flag's own value",
    "type": "multivariate",
    "default_value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
    "enabled": true,
    "variants": [
      {
        "id": 1,
        "value": "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
        "weight": 0,
        "key": "lanes_v1"
      }
    ]
  },
  {
    "id": 2,
    "name": "agent_routing_naive",
    "type": "multivariate",
    "default_value": "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
    "enabled": true,
    "variants": [
      {
        "id": 2,
        "value": "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}",
        "weight": 0,
        "key": "lanes_v1"
      }
    ]
  }
]
```

exit 0

