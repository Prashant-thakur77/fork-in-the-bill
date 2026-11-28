# The same job without the skill: plain CLI calls, full JSON

Same instance, same steps, flag `agent_routing_naive` and metrics `naive_task_cost` /
`naive_task_solved` on the same events: what an agent reads when it calls the CLI without
`--jq`. `$ENV` holds the environment key (shown as `<env>` in outputs). Writing the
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
      "uuid": "3489d49d-5553-4f43-8a51-8cff5f8a1f53",
      "name": "Fork in the Bill (self-hosted demo)",
      "created_date": "2026-11-28T20:16:21.229790Z",
      "webhook_notification_email": null,
      "num_seats": 1,
      "subscription": {
        "id": 1,
        "has_active_billing_periods": false,
        "current_billing_period": null,
        "deleted_at": null,
        "uuid": "f68c3229-479a-462a-9973-65a1cd06616b",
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
[{"id":1,"warehouse_type":"postgres","status":"connected","status_detail":null,"name":"Flagsmith database - Demo","config":{"source":"flagsmith_database"},"created_at":"2026-11-28T20:16:25.688752Z","total_events_received":885,"unique_events_count":5,"last_event_received_at":"2026-11-28T20:16:51.957000+00:00"}]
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
{"count":1,"next":null,"previous":null,"results":[{"id":1,"feature":{"id":1,"name":"agent_routing","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":1,"uuid":"1d4aa73d-33f1-4605-abab-31a59131d9d4","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":100.0,"key":"lanes_v1"}]},"name":"lanes_v1 delegate routing vs control (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered with its decision rule: prereg.md sha256 0f2375d74705a991ee725ceb3c56b8a155d17706e689e40f06f3b3f17d413d97","status":"completed","metrics":[{"id":1,"metric":1,"metric_name":"task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T20:16:37.505680Z"},{"id":2,"metric":2,"metric_name":"task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T20:16:37.505702Z"}],"created_at":"2026-11-28T20:16:37.504232Z","updated_at":"2026-11-28T20:17:01.726661Z","started_at":"2026-11-28T20:16:37.860783Z","ended_at":"2026-11-28T20:17:01.631092Z","rollout_decision":"variant","rollout_variant":1}],"status_counts":{"created":0,"running":0,"paused":0,"completed":1}}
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
{"count":2,"next":null,"previous":null,"results":[{"id":1,"name":"task_cost","description":"","aggregation":"mean","direction":"down","definition":{"event":"task_cost","version":1},"experiments":[{"id":1,"name":"lanes_v1 delegate routing vs control (simulated traffic)","status":"completed"}],"created_at":"2026-11-28T20:16:31.177167Z","updated_at":"2026-11-28T20:16:31.177179Z"},{"id":2,"name":"task_solved","description":"","aggregation":"occurrence","direction":"up","definition":{"event":"task_solved","version":1},"experiments":[{"id":1,"name":"lanes_v1 delegate routing vs control (simulated traffic)","status":"completed"}],"created_at":"2026-11-28T20:16:31.427076Z","updated_at":"2026-11-28T20:16:31.427091Z"}]}
```

exit 0

### 2. Create metric naive_task_cost

```console
$ flagsmith api api/v1/environments/$ENV/experiment-metrics/ -X POST --input - <<'J'
{"name": "naive_task_cost", "description": "", "aggregation": "mean", "direction": "down", "definition": {"version": 1, "event": "task_cost"}}
J
{"id":3,"name":"naive_task_cost","description":"","aggregation":"mean","direction":"down","definition":{"version":1,"event":"task_cost"},"experiments":[],"created_at":"2026-11-28T20:17:06.275020Z","updated_at":"2026-11-28T20:17:06.275034Z"}
```

exit 0

### 2. Create metric naive_task_solved

```console
$ flagsmith api api/v1/environments/$ENV/experiment-metrics/ -X POST --input - <<'J'
{"name": "naive_task_solved", "description": "", "aggregation": "occurrence", "direction": "up", "definition": {"version": 1, "event": "task_solved"}}
J
{"id":4,"name":"naive_task_solved","description":"","aggregation":"occurrence","direction":"up","definition":{"version":1,"event":"task_solved"},"experiments":[],"created_at":"2026-11-28T20:17:06.498408Z","updated_at":"2026-11-28T20:17:06.498424Z"}
```

exit 0

### 3. Pre-register: hash and tag

```console
$ sha256sum prereg-naive.md && git add prereg-naive.md && git commit -q -m 'Pre-register agent_routing_naive' && git tag prereg-naive && git log --oneline -1
72c401f9a28769ef2e73d8598c0bafc28179f690e150139e5e2ec21b29143c0e  prereg-naive.md
f5c259a Pre-register agent_routing_naive
```

exit 0

### 4. Create the experiment

```console
$ flagsmith api api/v1/environments/$ENV/experiments/ -X POST --input - <<'J'
{
  "feature": 2,
  "name": "naive run (simulated traffic)",
  "hypothesis": "Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 72c401f9a28769ef2e73d8598c0bafc28179f690e150139e5e2ec21b29143c0e",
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
{"id":2,"feature":2,"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 72c401f9a28769ef2e73d8598c0bafc28179f690e150139e5e2ec21b29143c0e","status":"created","created_at":"2026-11-28T20:17:06.827553Z","updated_at":"2026-11-28T20:17:06.847109Z","started_at":null,"ended_at":null,"rollout_decision":null,"rollout_variant":null}
```

exit 0

### 4. Start the experiment

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/start/ -X POST
{"id":2,"feature":{"id":2,"name":"agent_routing_naive","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":2,"uuid":"73c5de68-b67e-4617-82ae-813035045f0e","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":0.0,"key":"lanes_v1"}]},"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 72c401f9a28769ef2e73d8598c0bafc28179f690e150139e5e2ec21b29143c0e","status":"running","metrics":[{"id":3,"metric":3,"metric_name":"naive_task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T20:17:06.829047Z"},{"id":4,"metric":4,"metric_name":"naive_task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T20:17:06.829083Z"}],"created_at":"2026-11-28T20:17:06.827553Z","updated_at":"2026-11-28T20:17:07.267520Z","started_at":"2026-11-28T20:17:07.265882Z","ended_at":null,"rollout_decision":null,"rollout_variant":null}
```

exit 0

**Simulated traffic (not part of the skill, not counted):** `forkbill demo --n 200 --prefix naive --flag agent_routing_naive` plays 200 identities through the Flagsmith Python SDK. No model is called.

Simulator summary (its own arithmetic): `{"control":{"n":105,"cost_mean":0.5089,"solve_rate":0.3619},"lanes_v1":{"n":95,"cost_mean":0.3425,"solve_rate":0.5474}}`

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
{"results":{"as_of":"2026-11-28T20:17:21.701864Z","last_error_at":null,"refresh_requested_at":"2026-11-28T20:17:21.459508Z","payload":{"metrics":[{"variants":{"control":{"n":105,"sum":53.43300700000002,"sum_squares":29.870785516396992},"lanes_v1":{"n":95,"sum":32.53980100000001,"sum_squares":12.834336088775004}},"inference":{"lanes_v1":{"lift":-0.32691335880598454,"ci_low":-0.393652551149283,"ci_high":-0.2601741664626861,"chance_to_win":1.0}},"metric_id":3,"conversions_timeseries":null},{"variants":{"control":{"n":105,"sum":38.0,"sum_squares":38.0},"lanes_v1":{"n":95,"sum":52.0,"sum_squares":52.0}},"inference":{"lanes_v1":{"lift":0.5124653739612189,"ci_low":0.03677285079042075,"ci_high":0.9881578971320171,"chance_to_win":0.9826343204698045}},"metric_id":4,"conversions_timeseries":{"points":[{"bucket":"2026-11-28T20:00:00+00:00","converted_identities":{"control":38,"lanes_v1":52}}],"granularity":"hour"}}],"srm_p_value":null,"exposures_timeseries":{"points":[{"bucket":"2026-11-28T20:00:00+00:00","new_identities":{"control":105,"lanes_v1":95}}],"granularity":"hour"}},"is_final":false}}
```

exit 0

### 5. Read the experiment

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/
{"id":2,"feature":{"id":2,"name":"agent_routing_naive","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":2,"uuid":"73c5de68-b67e-4617-82ae-813035045f0e","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":0.0,"key":"lanes_v1"}]},"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 72c401f9a28769ef2e73d8598c0bafc28179f690e150139e5e2ec21b29143c0e","status":"running","metrics":[{"id":3,"metric":3,"metric_name":"naive_task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T20:17:06.829047Z"},{"id":4,"metric":4,"metric_name":"naive_task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T20:17:06.829083Z"}],"experiment_rollout":{"enabled":true,"rollout_percentage":100.0,"feature_state_value":{"type":"string","value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}"},"multivariate_feature_state_values":[{"multivariate_feature_option":2,"percentage_allocation":50.0}],"audience":{"match":"any","segments":[]}},"created_at":"2026-11-28T20:17:06.827553Z","updated_at":"2026-11-28T20:17:07.267520Z","started_at":"2026-11-28T20:17:07.265882Z","ended_at":null,"rollout_decision":null,"rollout_variant":null}
```

exit 0

### 7. End with the rollout decision

```console
$ flagsmith api api/v1/environments/$ENV/experiments/2/complete/ -X POST -F rollout_decision=variant -F rollout_variant=2
{"id":2,"feature":{"id":2,"name":"agent_routing_naive","type":"MULTIVARIATE","initial_value":"{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","multivariate_options":[{"id":2,"uuid":"73c5de68-b67e-4617-82ae-813035045f0e","type":"unicode","integer_value":null,"string_value":"{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"cache\":true,\"effort\":\"medium\"},\"delegate\":{\"model\":\"claude-haiku-5-5\",\"max_tokens\":2048,\"max_context_tokens\":24000,\"effort\":\"low\"},\"caps\":{\"turns\":40,\"usd_per_task\":0.60,\"seconds\":1200},\"prompt_variant\":\"delegate_v1\"}","boolean_value":null,"default_percentage_allocation":100.0,"key":"lanes_v1"}]},"name":"naive run (simulated traffic)","hypothesis":"Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 72c401f9a28769ef2e73d8598c0bafc28179f690e150139e5e2ec21b29143c0e","status":"completed","metrics":[{"id":3,"metric":3,"metric_name":"naive_task_cost","aggregation":"mean","direction":"down","expected_direction":"decrease","created_at":"2026-11-28T20:17:06.829047Z"},{"id":4,"metric":4,"metric_name":"naive_task_solved","aggregation":"occurrence","direction":"up","expected_direction":"not_decrease","created_at":"2026-11-28T20:17:06.829083Z"}],"created_at":"2026-11-28T20:17:06.827553Z","updated_at":"2026-11-28T20:17:25.828492Z","started_at":"2026-11-28T20:17:07.265882Z","ended_at":"2026-11-28T20:17:25.736208Z","rollout_decision":"variant","rollout_variant":2}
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

