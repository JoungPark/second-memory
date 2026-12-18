# Chat Context Card

## Epic

### User Story
As a user of Second Memory, I want to be able to record my personal reflections and ask questions about my memories in a single, seamless interface where the app immediately shows me relevant memories related to the notes I just saved.

### Why it matters
The current "switch modes" approach creates friction. By combining these into a single experience, users can immediately see the context of their recent reflections, which provides a more connected and "intelligent" feel to the app. It turns the app from a passive storage bin into an active companion that surfaces relevant information the moment it becomes useful.

### Use Cases
- **Case 1: Just Save (No context found)**
  - *User Action:* Records a note.
  - *App Response:* Note is saved. Since no relevant previous memories are found, nothing is shown in the UI.
- **Case 2: Ask (Existing)**
  - *User Action:* Asks a question.
  - *App Response:* App finds relevant memories and provides an answer.
- **Case 3: Save -> Memories Reminded**
  - *User Action:* Records a note.
  - *App Response:* App immediately displays a "Context Card" showing relevant previous memories.
- **Case 4: Save -> Memories Reminded -> Ask**
  - *User Action:* Records a note, sees the "Context Card" with previous memories, and clicks "Ask about these" with a new question.
  - *App Response:* The app initiates a chat session where the newly saved note, the memories from the Context Card, and the new question are all provided as context to the LLM for the first response.

### Acceptance Criteria
- [ ] A single chat interface replaces the separate "Self-Talk" and "Ask" screens.
- [ ] Users can trigger a "Save" action for personal notes.
- [ ] After a "Save" action, the UI displays a "Context Card" showing the most recent/relevant memories fetched from the database.
- [ ] If no relevant memories are found, the "Context Card" should state "No related memories found" or remain hidden (to be decided by design).
- [ ] The "Context Card" includes an "Ask about these" button.
- [ ] Clicking "Ask about these" focuses the input area and prepares the LLM to answer based on the shown memories.
- [ ] The history feed shows both saved notes and assistant responses in a single chronological stream.

### Design document

### Architecture and diagrams
- **ChatScreen:** A single component replacing the current mode-switching logic.
- **useChatHook:** A hook managing the state for both note-taking (history, submission status) and chat (session management, message list).
- **Context Card:** A transient UI element that appears above the input bar after a "Save" action.

### Database design
- No schema changes required. We will utilize existing `memory` and `chat` records.

### API specifications
- **Modified `POST /v1/memories`**: Add an optional `include_context` boolean flag. If `true`, the response will include an array of the most relevant memories found via vector search.
- **Modified `POST /v1/ask`**: The request will accept an optional array of `memoryIds` to be injected as context for the LLM.

### Technical decisions
- **Combined Response:** To optimize for latency, the retrieval of relevant memories is performed during the "Save" action and returned in the same response.
- **Context Injection:** For Case 4, the `ask-service` will accept an array of memory IDs. When the user clicks "Ask about these," the app sends the ID of the newly saved note + the IDs from the Context Card + the new question.
- **Free Context:** The "Context" memories are populated by a vector search, ensuring no extra credits are spent during the "reflection" phase.
- **Guided Transition:** A button on the Context Card will act as the bridge to the "Asking" phase.

### Verification and rollout
- Verify that "Save" actions do not consume LLM credits.
- Verify that the "Context Card" appears immediately after a successful "Save" when the flag is true.
- Verify that clicking "Ask about these" correctly passes the memories as context to the LLM.

### Tasks

### 002-1 Modify `memories-service` to support context return
- Update `CreateMemoryDto` to include an optional `include_context` flag.
- Update `MemoriesService.createMemory` to perform a vector search and include results in the response if the flag is set.
- Verify the response structure for both `true` and `false` flags.

### 002-2 Update `ask-service` to support context injection
- Update `AskMessageRequest` to include an optional array of `memoryIds`.
- Modify `AskService` to extract the content of these memories and include them in the LLM prompt.
- Verify that the first response in a "Context Injection" flow correctly uses the provided memories.

### 002-3 Build `useChatHook` and `ChatScreen`
- Create the UI for the single chat feed.
- Implement the "Context Card" UI component.
- Connect the "Save" and "Ask" buttons to the hook logic.
- Verify the UI transition from note-saving to asking.
