(define-constant ERR-NOT-AUTHORIZED (err u2000))
(define-constant ERR-NFT-NOT-FOUND (err u2001))
(define-constant ERR-INVALID-TREE-ID (err u2002))
(define-constant ERR-INVALID-SPECIES (err u2003))
(define-constant ERR-INVALID-LATITUDE (err u2004))
(define-constant ERR-INVALID-LONGITUDE (err u2005))
(define-constant ERR-INVALID-PLANTED-TIME (err u2006))
(define-constant ERR-INVALID-HEALTH (err u2007))
(define-constant ERR-RATE-LIMIT-EXCEEDED (err u2008))
(define-constant ERR-INVALID-METADATA (err u2009))
(define-constant ERR-ORACLE-NOT-VERIFIED (err u2010))
(define-constant ERR-TREE-ALREADY-EXISTS (err u2011))
(define-constant ERR-INVALID-OWNER (err u2012))
(define-constant ERR-TRANSFER-NOT-ALLOWED (err u2013))
(define-constant ERR-BURN-NOT-ALLOWED (err u2014))
(define-constant ERR-INVALID-URI (err u2015))
(define-constant ERR-MAX-TREES-EXCEEDED (err u2016))
(define-constant ERR-INVALID-STATUS (err u2017))
(define-constant ERR-INVALID-CARBON-ESTIMATE (err u2018))
(define-constant ERR-INVALID-LOCATION (err u2019))
(define-constant ERR-INVALID-UPDATE-PARAM (err u2020))

(define-data-var last-mint-time uint u0)
(define-data-var next-tree-id uint u0)
(define-data-var max-trees uint u1000000)
(define-data-var oracle-contract (optional principal) none)
(define-data-var mint-fee uint u100)
(define-data-var last-token-id uint u0)

(define-non-fungible-token tree-nft uint)

(define-map tree-metadata uint
  {
    species: (string-ascii 32),
    latitude: uint,
    longitude: uint,
    planted: uint,
    health: uint,
    status: bool,
    carbon-estimate: uint,
    location: (string-ascii 64),
    owner: principal
  }
)

(define-map tree-uri uint (string-ascii 256))

(define-map tree-updates uint
  {
    update-health: uint,
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-tree (id uint))
  (map-get? tree-metadata id)
)

(define-read-only (get-tree-uri (id uint))
  (ok (map-get? tree-uri id))
)

(define-read-only (get-owner (id uint))
  (ok (nft-get-owner? tree-nft id))
)

(define-read-only (get-last-token-id)
  (ok (var-get last-token-id))
)

(define-read-only (is-tree-registered (id uint))
  (is-some (map-get? tree-metadata id))
)

(define-private (validate-tree-id (id uint))
  (if (> id u0)
    (ok true)
    (err ERR-INVALID-TREE-ID))
)

(define-private (validate-species (species (string-ascii 32)))
  (if (and (> (len species) u0) (<= (len species) u32))
    (ok true)
    (err ERR-INVALID-SPECIES))
)

(define-private (validate-latitude (lat uint))
  (if (and (>= lat u0) (<= lat u90000000))
    (ok true)
    (err ERR-INVALID-LATITUDE))
)

(define-private (validate-longitude (lon uint))
  (if (and (>= lon u0) (<= lon u180000000))
    (ok true)
    (err ERR-INVALID-LONGITUDE))
)

(define-private (validate-planted-time (planted uint))
  (if (<= planted block-height)
    (ok true)
    (err ERR-INVALID-PLANTED-TIME))
)

(define-private (validate-health (health uint))
  (if (<= health u100)
    (ok true)
    (err ERR-INVALID-HEALTH))
)

(define-private (validate-carbon-estimate (estimate uint))
  (if (> estimate u0)
    (ok true)
    (err ERR-INVALID-CARBON-ESTIMATE))
)

(define-private (validate-location (loc (string-ascii 64)))
  (if (and (> (len loc) u0) (<= (len loc) u64))
    (ok true)
    (err ERR-INVALID-LOCATION))
)

(define-private (validate-uri (uri (string-ascii 256)))
  (if (<= (len uri) u256)
    (ok true)
    (err ERR-INVALID-URI))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p tx-sender))
    (ok true)
    (err ERR-NOT-AUTHORIZED))
)

(define-public (set-oracle-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get oracle-contract)) (err ERR-ORACLE-NOT-VERIFIED))
    (var-set oracle-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-trees (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-MAX-TREES-EXCEEDED))
    (asserts! (is-some (var-get oracle-contract)) (err ERR-ORACLE-NOT-VERIFIED))
    (var-set max-trees new-max)
    (ok true)
  )
)

(define-public (set-mint-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get oracle-contract)) (err ERR-ORACLE-NOT-VERIFIED))
    (var-set mint-fee new-fee)
    (ok true)
  )
)

(define-public (mint-tree
  (species (string-ascii 32))
  (latitude uint)
  (longitude uint)
  (planted uint)
  (carbon-estimate uint)
  (location (string-ascii 64))
  (uri (string-ascii 256))
)
  (let (
    (next-id (var-get next-tree-id))
    (current-max (var-get max-trees))
    (oracle (var-get oracle-contract))
  )
    (asserts! (< next-id current-max) (err ERR-MAX-TREES-EXCEEDED))
    (try! (validate-species species))
    (try! (validate-latitude latitude))
    (try! (validate-longitude longitude))
    (try! (validate-planted-time planted))
    (try! (validate-carbon-estimate carbon-estimate))
    (try! (validate-location location))
    (try! (validate-uri uri))
    (asserts! (> block-height (+ (var-get last-mint-time) u1)) (err ERR-RATE-LIMIT-EXCEEDED))
    (asserts! (is-none (nft-get-owner? tree-nft next-id)) (err ERR-TREE-ALREADY-EXISTS))
    (let ((oracle-recipient (unwrap! oracle (err ERR-ORACLE-NOT-VERIFIED))))
      (try! (stx-transfer? (var-get mint-fee) tx-sender oracle-recipient))
    )
    (try! (nft-mint? tree-nft next-id tx-sender))
    (map-set tree-metadata next-id
      {
        species: species,
        latitude: latitude,
        longitude: longitude,
        planted: planted,
        health: u100,
        status: true,
        carbon-estimate: carbon-estimate,
        location: location,
        owner: tx-sender
      }
    )
    (map-set tree-uri next-id uri)
    (var-set next-tree-id (+ next-id u1))
    (var-set last-token-id next-id)
    (var-set last-mint-time block-height)
    (print { event: "tree-minted", id: next-id })
    (ok next-id)
  )
)

(define-public (transfer (id uint) (sender principal) (recipient principal))
  (begin
    (asserts! (is-eq tx-sender sender) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-some (nft-get-owner? tree-nft id)) (err ERR-NFT-NOT-FOUND))
    (try! (nft-transfer? tree-nft id sender recipient))
    (let ((meta (unwrap! (map-get? tree-metadata id) (err ERR-NFT-NOT-FOUND))))
      (map-set tree-metadata id (merge meta { owner: recipient }))
    )
    (print { event: "tree-transferred", id: id })
    (ok true)
  )
)

(define-public (update-health (tree-id uint) (new-health uint))
  (let ((oracle (var-get oracle-contract)))
    (asserts! (is-some oracle) (err ERR-ORACLE-NOT-VERIFIED))
    (asserts! (is-eq tx-sender (unwrap! oracle (err ERR-ORACLE-NOT-VERIFIED))) (err ERR-NOT-AUTHORIZED))
    (try! (validate-health new-health))
    (let ((meta (unwrap! (map-get? tree-metadata tree-id) (err ERR-NFT-NOT-FOUND))))
      (map-set tree-metadata tree-id (merge meta { health: new-health }))
      (if (< new-health u10)
        (begin
          (try! (nft-burn? tree-nft tree-id (get owner meta)))
          (map-set tree-metadata tree-id (merge meta { status: false }))
          (print { event: "tree-burned", id: tree-id })
          (ok true)
        )
        (ok true)
      )
    )
  )
)

(define-public (get-tree-count)
  (ok (var-get next-tree-id))
)

(define-public (check-tree-existence (id uint))
  (ok (is-tree-registered id))
)