import { useState } from 'react';
import type { ModelChoice, ReasoningEffort } from '../../packages/contracts/index.ts';

export function effortLabel(level: ReasoningEffort) {
  return level === 'xhigh' ? 'Extra high' : level[0].toUpperCase() + level.slice(1);
}

export function ModelFields({
  models,
  modelId,
  reasoningEffort,
}: {
  models: ModelChoice[];
  modelId?: string | null;
  reasoningEffort?: ReasoningEffort | null;
}) {
  const [model, setModel] = useState(modelId ?? '');
  const [effort, setEffort] = useState(reasoningEffort ?? '');
  const current = models.find((item) => item.id === model);
  const levels = current?.efforts ?? [];
  const savedLevel =
    model === (modelId ?? '') && reasoningEffort && !levels.includes(reasoningEffort);
  function selectModel(value: string) {
    setModel(value);
    setEffort('');
  }
  return (
    <div className="modelFields">
      <label>
        Model
        {models.length ? (
          <select
            aria-label="Model"
            name="model"
            value={model}
            onChange={(e) => selectModel(e.target.value)}
          >
            {modelId && !models.some((item) => item.id === modelId) && (
              <option value={modelId}>{modelId} (saved)</option>
            )}
            {models.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            aria-label="Model"
            name="model"
            placeholder="Default or model ID"
            value={model}
            onChange={(e) => selectModel(e.target.value)}
          />
        )}
      </label>
      <label>
        Reasoning effort
        <select
          aria-label="Reasoning effort"
          name="reasoningEffort"
          value={effort}
          disabled={!levels.length && !savedLevel}
          onChange={(e) => setEffort(e.target.value)}
        >
          <option value="">
            {current?.defaultEffort
              ? 'Default · ' + effortLabel(current.defaultEffort)
              : !levels.length && current && !savedLevel
                ? 'Not supported'
                : 'Default'}
          </option>
          {savedLevel && (
            <option value={reasoningEffort}>{effortLabel(reasoningEffort)} (saved)</option>
          )}
          {levels.map((level) => (
            <option key={level} value={level}>
              {effortLabel(level)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
