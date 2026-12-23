# Concept
procedural art를 p5.js로 만드는데 이떄 semantic한 sturcutre을 표현하고 생성


# Workflow
- 유저가 프롬프트 입력
- entity와 process 노드들이 생김
- 확인해서 generate 누르면 p5.js procedural art가 생김

# Entity
- procedural art를 이루는 작은 primitive object 또는 collcetion
- behavior가 연결될 수 있음

# Behavior
- entity 한개 또는 다수에 가해지는 behavior/process/change
- constraint (object/collection 간의 관계), transformation
- tag가 여러개 달릴 수 있음
  - temporal, spatial, stylistic, user interaction


* behavior, entity 모두 심플한 코드를 활용해서 썸네일을 그려넣어야함

# 기타 주의사항
- 다른 프로젝트 참고금지
- react+vite
- p5.js 기반으로 생성
- gpt 6.2 sol reasoning medium 사용
- 최대한 llm이 직접 디자인하게 하고 predefined list중에 골라서 하게 하는 걸 막도록 프롬프팅하셈
- 프롬프트 내가 체크할 수 있게 한폴더에 모아두셈
- abstraction때문에 expressiveness가 떨어지게 하지 마셈
- .env사용
- ai-log 따로 폴더 만들어서 json으로 기록되도록해줘