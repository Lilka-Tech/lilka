# R02 V36: CPU por identidade observada

| Janela | Categoria | Original %núcleo | Candidato %núcleo | Delta pp |
|---|---|---:|---:|---:|
| visible | backend | 0.9074 | 0.8557 | -0.0518 |
| visible | electron-main | 0.1557 | 0.1476 | -0.0081 |
| visible | other-owned-descendants | 52.3089 | 0.2204 | -52.0885 |
| hidden | backend | 0.9567 | 0.9078 | -0.0489 |
| hidden | electron-main | 0.1086 | 0.1004 | -0.0082 |
| hidden | other-owned-descendants | 52.4671 | 0.0317 | -52.4354 |
| restored | backend | 0.9299 | 0.9223 | -0.0076 |
| restored | electron-main | 0.1005 | 0.0926 | -0.0079 |
| restored | other-owned-descendants | 52.6167 | 0.0226 | -52.5940 |

- Roles derive only from exact backendOwnership.pid and owned MAIN nativeBefore.pid; remaining owned descendants are not labeled renderer/GPU without role proof.
- Each delta uses same PID+native startTime at both sampled endpoints inside its window. Short-lived or missing processes are excluded, so CPU is a sampled lower bound.
- Sample interval is shorter than observation window; this attribution is not the exact original idle metric.
- No causal attribution to GPU, rendering, JavaScript or one optimization; native profiler/role identity required.
- ACP metric is first scripted turn full expected text visible after submit, not first token/TTFT or paint.
