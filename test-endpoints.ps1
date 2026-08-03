$base = "http://localhost:5000/api/v1"
$ct   = @{ "Content-Type" = "application/json" }
$ts   = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

function Hit {
    param($label, $method, $url, $body = $null, [hashtable]$xh = @{}, [int]$expect = 0)
    $hdrs = $ct.Clone()
    foreach ($k in $xh.Keys) { $hdrs[$k] = $xh[$k] }
    try {
        $p = @{ Uri=$url; Method=$method; Headers=$hdrs; ErrorAction="Stop" }
        if ($body) { $p.Body = ($body | ConvertTo-Json -Depth 5) }
        $r = Invoke-RestMethod @p
        if ($expect -ge 400) {
            Write-Host "FAIL  $label  [expected HTTP $expect, got 2xx]" -ForegroundColor Red
        } else {
            Write-Host "PASS  $label" -ForegroundColor Green
        }
        return $r
    } catch {
        $code = $_.Exception.Response.StatusCode.value__
        $msg  = $_.ErrorDetails.Message
        if ($expect -ne 0 -and $code -eq $expect) {
            Write-Host "PASS  $label  [HTTP $code as expected]" -ForegroundColor Green
        } else {
            Write-Host "FAIL  $label  [HTTP $code]  $msg" -ForegroundColor Red
        }
        return $null
    }
}

# ─── HEALTH ───────────────────────────────────────────────────────────────────
Write-Host "`n=== HEALTH ===" -ForegroundColor Cyan
Hit "GET /health" GET "http://localhost:5000/health"

# ─── REGISTER ────────────────────────────────────────────────────────────────
Write-Host "`n=== REGISTER ===" -ForegroundColor Cyan
$rEmail = "reader$ts@oabtest.dev"
$wEmail = "writer$ts@oabtest.dev"
$aEmail = "admin$ts@oabtest.dev"
$rUser  = "reader$ts"
$wUser  = "writer$ts"
$aUser  = "admin$ts"

$reader = Hit "POST /auth/register reader" POST "$base/auth/register" @{
    email=$rEmail; password="R3@der${ts}Px!z"; name="Test Reader"
    username=$rUser; role="reader"; gender="prefer_not_to_say"
    favoriteGenres=@("Romance","Fiction")
}
$writer = Hit "POST /auth/register writer" POST "$base/auth/register" @{
    email=$wEmail; password="Wr1t3r${ts}Px!z"; name="Test Writer"
    username=$wUser; role="writer"; gender="male"
    favoriteGenres=@("Fiction")
}
$adm = Hit "POST /auth/register admin" POST "$base/auth/register" @{
    email=$aEmail; password="4dm1n${ts}Px!z"; name="Test Admin"
    username=$aUser; role="reader"
}
Hit "POST /auth/register duplicate email" POST "$base/auth/register" @{
    email=$rEmail; password="R3@der${ts}Px!z"; name="Dup"; username="dup$ts"
} -expect 409

# ─── LOGIN ────────────────────────────────────────────────────────────────────
Write-Host "`n=== LOGIN ===" -ForegroundColor Cyan
$loginR = Hit "POST /auth/login reader" POST "$base/auth/login" @{ email=$rEmail; password="R3@der${ts}Px!z" }
$loginW = Hit "POST /auth/login writer" POST "$base/auth/login" @{ email=$wEmail; password="Wr1t3r${ts}Px!z" }
$loginA = Hit "POST /auth/login admin"  POST "$base/auth/login" @{ email=$aEmail; password="4dm1n${ts}Px!z" }
Hit "POST /auth/login bad email"    POST "$base/auth/login" @{ email="nobody@nowhere.dev"; password="anything" } -expect 401

$rId = if ($loginR) { $loginR.profile.id } else { $reader.id }
$wId = if ($loginW) { $loginW.profile.id } else { $writer.id }
$aId = if ($loginA) { $loginA.profile.id } else { $adm.id }
Write-Host "  Reader id: $rId  |  Writer id: $wId  |  Admin id: $aId"

$rh = @{ "x-dev-user-id" = $rId }
$wh = @{ "x-dev-user-id" = $wId }
$ah = @{ "x-dev-user-id" = $aId }

# ─── AUTH PROFILE ─────────────────────────────────────────────────────────────
Write-Host "`n=== AUTH PROFILE ===" -ForegroundColor Cyan
Hit "GET /auth/profile"            GET   "$base/auth/profile" -xh $rh
Hit "GET /auth/profile no-auth"    GET   "$base/auth/profile" -expect 401
Hit "PATCH /auth/profile"          PATCH "$base/auth/profile" @{ bio="Love reading!"; nationality="Nigerian" } -xh $rh
Hit "GET /users/:username public"  GET   "$base/users/$rUser"

# ─── HOME ─────────────────────────────────────────────────────────────────────
Write-Host "`n=== HOME ===" -ForegroundColor Cyan
Hit "GET /home unauthed"  GET "$base/home"
Hit "GET /home authed"    GET "$base/home" -xh $rh

# ─── BOOKS CATALOGUE (empty) ──────────────────────────────────────────────────
Write-Host "`n=== BOOKS (empty catalogue) ===" -ForegroundColor Cyan
Hit "GET /books"               GET "$base/books"
Hit "GET /books/featured"      GET "$base/books/featured"
Hit "GET /books/genres"        GET "$base/books/genres"
Hit "GET /books/recommendations" GET "$base/books/recommendations" -xh $rh
Hit "GET /books bad-id"        GET "$base/books/notanid" -expect 400

# ─── WRITER — BOOK CRUD ───────────────────────────────────────────────────────
Write-Host "`n=== WRITER BOOKS ===" -ForegroundColor Cyan
Hit "GET /writer/books no-auth" GET "$base/writer/books" -expect 401

$book = Hit "POST /writer/books create" POST "$base/writer/books" @{
    title="Atomic Habits"
    description="An easy and proven way to build good habits and break bad ones. A practical framework for improvement."
    coverImage="https://example.com/cover.jpg"
    genres=@("Self-Help","Non-Fiction")
    accessTier="free"; visibility="public"
} -xh $wh

$bookId = if ($book) { $book.id } else { $null }
Write-Host "  bookId: $bookId"

Hit "GET /writer/books library"  GET   "$base/writer/books" -xh $wh
Hit "PATCH /writer/books update" PATCH "$base/writer/books/$bookId" @{ description="Updated description for this book." } -xh $wh
Hit "GET /writer/books single"   GET   "$base/writer/books/$bookId" -xh $wh

# ─── WRITER — CHAPTERS ────────────────────────────────────────────────────────
Write-Host "`n=== WRITER CHAPTERS ===" -ForegroundColor Cyan
$ch1 = Hit "POST chapter 1 (preview+published)" POST "$base/writer/books/$bookId/chapters" @{
    title="The Fundamentals"; chapterNumber=1
    body="Chapter one covers habit fundamentals. Tiny changes compound over time to remarkable results."
    isPreview=$true; status="published"
} -xh $wh

$ch2 = Hit "POST chapter 2" POST "$base/writer/books/$bookId/chapters" @{
    title="How Habits Work"; chapterNumber=2
    body="Chapter two covers the habit loop: cue craving response reward. This pattern is the backbone of every habit."
    isPreview=$false; status="published"
} -xh $wh

$chId = if ($ch1) { $ch1.id } else { $null }
Write-Host "  chapterId: $chId"

Hit "PATCH chapter title"           PATCH "$base/writer/books/$bookId/chapters/$chId" @{ title="The Fundamentals v2" } -xh $wh
Hit "POST chapter dup number"       POST  "$base/writer/books/$bookId/chapters" @{ title="Dup"; chapterNumber=1; body="Dup test." } -xh $wh -expect 409
Hit "GET /writer/books with chapters" GET "$base/writer/books/$bookId" -xh $wh

# ─── WRITER — SUBMIT ──────────────────────────────────────────────────────────
Write-Host "`n=== WRITER SUBMIT ===" -ForegroundColor Cyan
Hit "POST submit book"       POST "$base/writer/books/$bookId/submit" -xh $wh
Hit "POST submit again"      POST "$base/writer/books/$bookId/submit" -xh $wh -expect 409

# ─── WRITER — HOME / PROFILE / ANALYTICS ─────────────────────────────────────
Write-Host "`n=== WRITER HOME / PROFILE / ANALYTICS ===" -ForegroundColor Cyan
Hit "GET /writer/home"      GET "$base/writer/home"      -xh $wh
Hit "GET /writer/profile"   GET "$base/writer/profile"   -xh $wh
Hit "GET /writer/analytics" GET "$base/writer/analytics" -xh $wh

# ─── PROMOTE ADMIN ────────────────────────────────────────────────────────────
Write-Host "`n=== PROMOTE ADMIN ===" -ForegroundColor Cyan
$promoteResult = node scripts/promote-admin.js $aId 2>&1
Write-Host "  Promote result: $promoteResult"

# ─── ADMIN ENDPOINTS ──────────────────────────────────────────────────────────
Write-Host "`n=== ADMIN ENDPOINTS ===" -ForegroundColor Cyan
Hit "GET /admin/dashboard no-auth"       GET "$base/admin/dashboard" -expect 401
Hit "GET /admin/dashboard reader(403)"   GET "$base/admin/dashboard" -xh $rh -expect 403
Hit "GET /admin/dashboard admin"         GET "$base/admin/dashboard" -xh $ah
Hit "GET /admin/users"                   GET "$base/admin/users"     -xh $ah
Hit "GET /admin/books"                   GET "$base/admin/books"     -xh $ah
Hit "GET /admin/reports"                 GET "$base/admin/reports"   -xh $ah
Hit "GET /admin/analytics"               GET "$base/admin/analytics" -xh $ah
Hit "GET /admin/audit-logs"              GET "$base/admin/audit-logs" -xh $ah

# Approve + feature the submitted book
Hit "PATCH /admin/books approve+feature" PATCH "$base/admin/books/$bookId/status" @{
    status="published"; isFeatured=$true
} -xh $ah

# ─── BOOKS AFTER APPROVAL ─────────────────────────────────────────────────────
Write-Host "`n=== BOOKS AFTER APPROVAL ===" -ForegroundColor Cyan
Hit "GET /books (published)"        GET "$base/books"
Hit "GET /books/featured"           GET "$base/books/featured"
Hit "GET /books/genres"             GET "$base/books/genres"
Hit "GET /books/:id detail"         GET "$base/books/$bookId"
Hit "GET /books/:id/chapters"       GET "$base/books/$bookId/chapters"
Hit "GET /books/:id/chapters/:chId" GET "$base/books/$bookId/chapters/$chId" -xh $rh
Hit "GET /books/:id/reviews empty"  GET "$base/books/$bookId/reviews"

# ─── REVIEWS ──────────────────────────────────────────────────────────────────
Write-Host "`n=== REVIEWS ===" -ForegroundColor Cyan
$review = Hit "POST review" POST "$base/books/$bookId/reviews" @{
    rating=5; title="Brilliant"; body="This book changed my life completely. Highly recommended."
} -xh $rh

$reviewId = if ($review) { $review.id } else { $null }
Hit "POST review duplicate"         POST   "$base/books/$bookId/reviews" @{ rating=3; title="OK"; body="Fine but nothing special for me." } -xh $rh -expect 409
Hit "GET /books/:id/reviews"        GET    "$base/books/$bookId/reviews"
Hit "PATCH /books/reviews/:id"      PATCH  "$base/books/reviews/$reviewId" @{ rating=4; body="Updated review body, even better on reflection after rereading." } -xh $rh
Hit "DELETE /books/reviews/:id"     DELETE "$base/books/reviews/$reviewId" -xh $rh

# ─── READER PERSONAL ──────────────────────────────────────────────────────────
Write-Host "`n=== READER PERSONAL ===" -ForegroundColor Cyan
Hit "GET /me/bookmarks empty"       GET    "$base/me/bookmarks" -xh $rh
Hit "POST bookmark"                 POST   "$base/books/$bookId/bookmarks" @{ chapterId=$chId; position=120 } -xh $rh
Hit "GET /me/bookmarks with data"   GET    "$base/me/bookmarks" -xh $rh
Hit "DELETE bookmark"               DELETE "$base/books/$bookId/bookmarks" -xh $rh

Hit "GET /me/favourites empty"      GET "$base/me/favourites" -xh $rh
Hit "PUT favourite on"              PUT "$base/books/$bookId/favourite" -xh $rh
Hit "GET /me/favourites with data"  GET "$base/me/favourites" -xh $rh
Hit "PUT favourite off (toggle)"    PUT "$base/books/$bookId/favourite" -xh $rh

Hit "PUT /books/:id/progress"       PUT "$base/books/$bookId/progress" @{
    chapterId=$chId; position=500; percentComplete=45; isCompleted=$false
} -xh $rh
Hit "GET /me/progress"              GET "$base/me/progress" -xh $rh

# ─── READING EVENTS ───────────────────────────────────────────────────────────
Write-Host "`n=== READING EVENTS ===" -ForegroundColor Cyan
Hit "POST reading-events batch" POST "$base/reading-events" @{
    events=@(
        @{ bookId=$bookId; chapterId=$chId; eventType="session_start";    idempotencyKey="evt-$ts-001"; occurredAt="2026-08-03T10:00:00Z" }
        @{ bookId=$bookId; chapterId=$chId; eventType="chapter_complete"; durationSeconds=600; wordsRead=250; idempotencyKey="evt-$ts-002"; occurredAt="2026-08-03T10:10:00Z" }
    )
} -xh $rh
Hit "POST reading-events dedup" POST "$base/reading-events" @{
    events=@(
        @{ bookId=$bookId; chapterId=$chId; eventType="session_start"; idempotencyKey="evt-$ts-001"; occurredAt="2026-08-03T10:00:00Z" }
    )
} -xh $rh
Hit "GET /me/reading-analytics"     GET "$base/me/reading-analytics" -xh $rh

# ─── READER PROFILE PAGES ─────────────────────────────────────────────────────
Write-Host "`n=== READER PROFILE ===" -ForegroundColor Cyan
Hit "GET /me/profile"              GET  "$base/me/profile"   -xh $rh
Hit "GET /me/notifications"        GET  "$base/me/notifications" -xh $rh
Hit "POST /me/notifications/read-all" POST "$base/me/notifications/read-all" -xh $rh
Hit "GET /me/streak"               GET  "$base/me/streak"    -xh $rh
Hit "GET /me/badges"               GET  "$base/me/badges"    -xh $rh
Hit "GET /me/subscription"         GET  "$base/me/subscription" -xh $rh

# ─── ADMIN USER MANAGEMENT ────────────────────────────────────────────────────
Write-Host "`n=== ADMIN USER MANAGEMENT ===" -ForegroundColor Cyan
Hit "GET /admin/users/:id"               GET   "$base/admin/users/$rId" -xh $ah
Hit "PATCH suspend user"                 PATCH "$base/admin/users/$rId/status" @{ status="suspended"; reason="Test" } -xh $ah
Hit "GET /auth/profile when suspended"   GET   "$base/auth/profile" -xh $rh -expect 403
Hit "PATCH reactivate user"              PATCH "$base/admin/users/$rId/status" @{ status="active"; reason="Restored" } -xh $ah
Hit "GET /auth/profile after reactivate" GET   "$base/auth/profile" -xh $rh
Hit "GET /admin/audit-logs"              GET   "$base/admin/audit-logs" -xh $ah

# ─── VALIDATION EDGE CASES ────────────────────────────────────────────────────
Write-Host "`n=== VALIDATION ===" -ForegroundColor Cyan
Hit "POST register missing fields"   POST "$base/auth/register" @{ email="bad" } -expect 400
Hit "POST register weak password"    POST "$base/auth/register" @{ email="x@x.com"; password="weak"; name="X"; username="xuser" } -expect 400
Hit "GET /me/profile no-auth"        GET  "$base/me/profile" -expect 401
Hit "GET /admin/dashboard no-auth"   GET  "$base/admin/dashboard" -expect 401

Write-Host "`n=== ALL TESTS COMPLETE ===" -ForegroundColor Cyan
