// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { uploadCoverImage } from '../../media/upload-ops'

// Uploads a cover (JPEG or PNG, max 2 MB) from the dashboard. The body is the raw file.
export default defineEventHandler(async event => await uploadCoverImage(event, await requireSessionActor(event)))
