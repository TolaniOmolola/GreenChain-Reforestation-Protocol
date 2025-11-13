(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-PROJECT-NOT-FOUND u101)
(define-constant ERR-PROJECT-INACTIVE u102)
(define-constant ERR-INVALID-AMOUNT u103)
(define-constant ERR-INVALID-MILESTONE u104)
(define-constant ERR-MILESTONE-ALREADY-RELEASED u105)
(define-constant ERR-INSUFFICIENT-FUNDS u106)
(define-constant ERR-REFUND-FAILED u107)
(define-constant ERR-INVALID-PROJECT-STATUS u108)
(define-constant ERR-INVALID-LOCATION u109)
(define-constant ERR-INVALID-CO2-ESTIMATE u110)
(define-constant ERR-ORACLE-NOT-SET u111)
(define-constant ERR-GOVERNANCE-NOT-SET u112)
(define-constant ERR-PROJECT-ALREADY-EXISTS u113)
(define-constant ERR-INVALID-REFUND-PERIOD u114)
(define-constant ERR-MAX-PROJECTS-EXCEEDED u115)

(define-data-var next-project-id uint u0)
(define-data-var max-projects uint u500)
(define-data-var governance-contract (optional principal) none)
(define-data-var oracle-contract (optional principal) none)
(define-data-var refund-window uint u20160)

(define-map projects
  uint
  {
    name: (string-utf8 64),
    location: (string-utf8 100),
    total-funds: uint,
    raised-funds: uint,
    co2-estimate: uint,
    status: (string-ascii 20),
    creator: principal,
    created-at: uint,
    refundable-until: uint,
    tree-count: uint
  }
)

(define-map investments
  { project-id: uint, investor: principal }
  { amount: uint, timestamp: uint, refunded: bool }
)

(define-map milestones
  { project-id: uint, milestone-id: uint }
  { description: (string-utf8 128), percentage: uint, released: bool }
)

(define-map project-milestone-count uint uint)

(define-read-only (get-project (project-id uint))
  (map-get? projects project-id)
)

(define-read-only (get-investment (project-id uint) (investor principal))
  (map-get? investments { project-id: project-id, investor: investor })
)

(define-read-only (get-milestone (project-id uint) (milestone-id uint))
  (map-get? milestones { project-id: project-id, milestone-id: milestone-id })
)

(define-read-only (get-milestone-count (project-id uint))
  (default-to u0 (map-get? project-milestone-count project-id))
)

(define-read-only (is-governance (caller principal))
  (match (var-get governance-contract)
    gov (is-eq gov caller)
    false
  )
)

(define-read-only (is-oracle (caller principal))
  (match (var-get oracle-contract)
    oracle (is-eq oracle caller)
    false
  )
)

(define-private (validate-project-name (name (string-utf8 64)))
  (if (and (> (len name) u0) (<= (len name) u64))
    (ok true)
    (err ERR-INVALID-PROJECT-STATUS))
)

(define-private (validate-location (loc (string-utf8 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
    (ok true)
    (err ERR-INVALID-LOCATION))
)

(define-private (validate-co2-estimate (co2 uint))
  (if (> co2 u0)
    (ok true)
    (err ERR-INVALID-CO2-ESTIMATE))
)

(define-private (validate-amount (amount uint))
  (if (> amount u0)
    (ok true)
    (err ERR-INVALID-AMOUNT))
)

(define-private (validate-milestone-percentage (pct uint))
  (if (and (> pct u0) (<= pct u100))
    (ok true)
    (err ERR-INVALID-MILESTONE))
)

(define-public (set-governance (new-gov principal))
  (begin
    (asserts! (is-none (var-get governance-contract)) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-gov tx-sender)) (err ERR-NOT-AUTHORIZED))
    (var-set governance-contract (some new-gov))
    (ok true)
  )
)

(define-public (set-oracle (new-oracle principal))
  (begin
    (asserts! (is-governance tx-sender) (err ERR-NOT-AUTHORIZED))
    (var-set oracle-contract (some new-oracle))
    (ok true)
  )
)

(define-public (set-refund-window (blocks uint))
  (begin
    (asserts! (is-governance tx-sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (> blocks u1440) (err ERR-INVALID-REFUND-PERIOD))
    (var-set refund-window blocks)
    (ok true)
  )
)

(define-public (create-project
  (name (string-utf8 64))
  (location (string-utf8 100))
  (total-funds uint)
  (co2-estimate uint)
  (tree-count uint)
  (milestones (list 10 { description: (string-utf8 128), percentage: uint }))
)
  (let (
    (project-id (var-get next-project-id))
    (current-max (var-get max-projects))
  )
    (asserts! (< project-id current-max) (err ERR-MAX-PROJECTS-EXCEEDED))
    (try! (validate-project-name name))
    (try! (validate-location location))
    (try! (validate-amount total-funds))
    (try! (validate-co2-estimate co2-estimate))
    (asserts! (> tree-count u0) (err ERR-INVALID-AMOUNT))
    (fold check-milestone-total milestones (ok u0))
    (map-set projects project-id
      {
        name: name,
        location: location,
        total-funds: total-funds,
        raised-funds: u0,
        co2-estimate: co2-estimate,
        status: "active",
        creator: tx-sender,
        created-at: block-height,
        refundable-until: (+ block-height (var-get refund-window)),
        tree-count: tree-count
      }
    )
    (var-set next-project-id (+ project-id u1))
    (map-set project-milestone-count project-id (len milestones))
    (fold insert-milestone-iter (map-index u0 milestones) (ok project-id))
  )
)

(define-private (check-milestone-total (milestone { description: (string-utf8 128), percentage: uint }) (acc (response uint uint)))
  (match acc
    sum (let ((total (+ sum (get percentage milestone))))
          (if (<= total u100)
            (ok total)
            (err ERR-INVALID-MILESTONE)))
    err err
  )
)

(define-private (insert-milestone-iter (indexed { index: uint, value: { description: (string-utf8 128), percentage: uint } }) (prev (response uint uint)))
  (let ((project-id (unwrap! prev (err ERR-INVALID-MILESTONE)))
        (milestone (get value indexed))
        (milestone-id (get index indexed)))
    (map-set milestones
      { project-id: project-id, milestone-id: milestone-id }
      { description: (get description milestone), percentage: (get percentage milestone), released: false }
    )
    (ok project-id)
  )
)

(define-private (map-index (index uint) (value { description: (string-utf8 128), percentage: uint }))
  { index: index, value: value }
)

(define-public (invest (project-id uint) (amount uint))
  (let (
    (project (unwrap! (map-get? projects project-id) (err ERR-PROJECT-NOT-FOUND)))
    (existing (default-to { amount: u0, timestamp: u0, refunded: false } (map-get? investments { project-id: project-id, investor: tx-sender })))
  )
    (asserts! (is-eq (get status project) "active") (err ERR-PROJECT-INACTIVE))
    (try! (validate-amount amount))
    (asserts! (<= (+ (get raised-funds project) amount) (get total-funds project)) (err ERR-INSUFFICIENT-FUNDS))
    (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    (map-set projects project-id
      (merge project { raised-funds: (+ (get raised-funds project) amount) })
    )
    (map-set investments
      { project-id: project-id, investor: tx-sender }
      { amount: (+ (get amount existing) amount), timestamp: block-height, refunded: false }
    )
    (ok true)
  )
)

(define-public (release-milestone (project-id uint) (milestone-id uint))
  (let (
    (project (unwrap! (map-get? projects project-id) (err ERR-PROJECT-NOT-FOUND)))
    (milestone (unwrap! (map-get? milestones { project-id: project-id, milestone-id: milestone-id }) (err ERR-INVALID-MILESTONE)))
    (recipient (get creator project))
  )
    (asserts! (is-oracle tx-sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (get released milestone)) (err ERR-MILESTONE-ALREADY-RELEASED))
    (let ((release-amount (/ (* (get raised-funds project) (get percentage milestone)) u100)))
      (try! (as-contract (stx-transfer? release-amount tx-sender recipient)))
      (map-set milestones
        { project-id: project-id, milestone-id: milestone-id }
        (merge milestone { released: true })
      )
      (ok release-amount)
    )
  )
)

(define-public (refund-investment (project-id uint))
  (let (
    (project (unwrap! (map-get? projects project-id) (err ERR-PROJECT-NOT-FOUND)))
    (investment (unwrap! (map-get? investments { project-id: project-id, investor: tx-sender }) (err ERR-INVALID-AMOUNT)))
  )
    (asserts! (not (get refunded investment)) (err ERR-REFUND-FAILED))
    (asserts! (< block-height (get refundable-until project)) (err ERR-REFUND-FAILED))
    (asserts! (> (get amount investment) u0) (err ERR-INVALID-AMOUNT))
    (try! (as-contract (stx-transfer? (get amount investment) tx-sender tx-sender)))
    (map-set investments
      { project-id: project-id, investor: tx-sender }
      (merge investment { refunded: true })
    )
    (map-set projects project-id
      (merge project { raised-funds: (- (get raised-funds project) (get amount investment)) })
    )
    (ok true)
  )
)

(define-public (complete-project (project-id uint))
  (let ((project (unwrap! (map-get? projects project-id) (err ERR-PROJECT-NOT-FOUND))))
    (asserts! (is-governance tx-sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (>= (get raised-funds project) (get total-funds project)) (err ERR-INSUFFICIENT-FUNDS))
    (map-set projects project-id
      (merge project { status: "completed" })
    )
    (ok true)
  )
)

(define-public (fail-project (project-id uint))
  (let ((project (unwrap! (map-get? projects project-id) (err ERR-PROJECT-NOT-FOUND))))
    (asserts! (is-oracle tx-sender) (err ERR-NOT-AUTHORIZED))
    (map-set projects project-id
      (merge project { status: "failed" })
    )
    (ok true)
  )
)