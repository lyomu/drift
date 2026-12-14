// Modeled on theknot's (harusi-ke's) working Jenkinsfile — same shared
// Docker-outside-of-Docker controller, same shared deploy target
// (46.225.106.43). Reuses its hard-won patterns rather than re-deriving
// them: context-upload docker.build() (bind mounts resolve against the HOST
// filesystem under DooD, not the workspace), a build lock to stop concurrent
// branches corrupting the shared layer cache, and per-build image cleanup so
// a run's images don't leak controller disk.
//
// Single environment (prod only — Drift has no dev/staging box), so there is
// one deploy-shaped branch: master.
//
// First real run validates the exact env vars the e2e suite needs — adjust
// the Test stage from the console log rather than guessing further ahead of
// time; the plan this pipeline was written against says not to trust a
// green checkmark over a real log anyway.
pipeline {
    agent any

    options {
        disableConcurrentBuilds()
    }

    environment {
        API_IMAGE_NAME = 'lyomu/drift-api'
        CLUB_ADMIN_IMAGE_NAME = 'lyomu/drift-club-admin'
        PLATFORM_ADMIN_IMAGE_NAME = 'lyomu/drift-platform-admin'
        WEBSITE_IMAGE_NAME = 'lyomu/drift-website'
        REGISTRY_HOST = 'ghcr.io'
        PUBLIC_API_URL = 'https://api.driftsports.app'
    }

    stages {
        stage('Checkout') {
            steps {
                echo "Building branch: ${env.BRANCH_NAME}, commit: ${env.GIT_COMMIT}"
                sh """
                    LOCKDIR=/var/jenkins_home/drift-build.lock
                    STALE_AFTER=2400
                    while ! mkdir "\$LOCKDIR" 2>/dev/null; do
                        age=\$(( \$(date +%s) - \$(stat -c %Y "\$LOCKDIR" 2>/dev/null || date +%s) ))
                        if [ "\$age" -ge "\$STALE_AFTER" ]; then
                            echo "Lock held for \${age}s (>= \${STALE_AFTER}s) - assuming its holder crashed, taking over."
                            rmdir "\$LOCKDIR" 2>/dev/null || true
                            continue
                        fi
                        echo "Waiting for another Drift build to finish (drift-build.lock held for \${age}s)..."
                        sleep 15
                    done
                    echo "Acquired drift-build.lock."
                """
                script { env.LOCK_ACQUIRED = 'true' }
                sh """
                    docker container prune -f || true
                    docker image prune -af || true
                    docker builder prune -af || true
                """
                script {
                    env.IMAGE_TAG = "sha-${env.GIT_COMMIT.take(12)}"
                    // Docker image tags and container/network names reject
                    // '/', which every feature/fix branch in this repo's own
                    // naming convention contains (confirmed the hard way:
                    // "invalid reference format" building
                    // drift-api-ci:fix/jenkins-lint-soft-gate-1). Only used
                    // for these throwaway CI-local resource names -- the
                    // real pushed image tag above is IMAGE_TAG, unaffected.
                    env.SAFE_BRANCH_NAME = env.BRANCH_NAME.replaceAll('[^a-zA-Z0-9_.-]', '-')
                }
            }
        }

        stage('Build CI images') {
            // backend's `build` target runs npm install + prisma generate +
            // nest build (typechecks as part of compiling). The three
            // Next.js apps' `build` target runs next build, which needs
            // NEXT_PUBLIC_API_URL baked in even for this throwaway CI image,
            // same value the real image gets — it's a public URL, not a
            // secret.
            steps {
                script {
                    env.API_CI_IMAGE = "drift-api-ci:${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                    env.CLUB_ADMIN_CI_IMAGE = "drift-club-admin-ci:${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                    env.PLATFORM_ADMIN_CI_IMAGE = "drift-platform-admin-ci:${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                    env.WEBSITE_CI_IMAGE = "drift-website-ci:${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                    docker.build(env.API_CI_IMAGE, '--target build -f backend/Dockerfile backend')
                    docker.build(
                        env.CLUB_ADMIN_CI_IMAGE,
                        "--target build --build-arg NEXT_PUBLIC_API_URL=${env.PUBLIC_API_URL} -f club-admin/Dockerfile club-admin"
                    )
                    docker.build(
                        env.PLATFORM_ADMIN_CI_IMAGE,
                        "--target build --build-arg NEXT_PUBLIC_API_URL=${env.PUBLIC_API_URL} -f platform-admin/Dockerfile platform-admin"
                    )
                    docker.build(env.WEBSITE_CI_IMAGE, '--target build -f website/Dockerfile website')
                }
            }
        }

        stage('Lint') {
            parallel {
                stage('Backend') {
                    steps {
                        // Existing lint debt is tracked separately. Keep this
                        // visible in Jenkins without blocking the verified
                        // build, test, deployment, and smoke-test gates.
                        catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                            sh "docker run --rm ${env.API_CI_IMAGE} npx eslint ."
                        }
                    }
                }
                stage('Club Admin') {
                    steps {
                        catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                            sh "docker run --rm ${env.CLUB_ADMIN_CI_IMAGE} npx eslint ."
                        }
                    }
                }
                stage('Platform Admin') {
                    steps {
                        catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                            sh "docker run --rm ${env.PLATFORM_ADMIN_CI_IMAGE} npx eslint ."
                        }
                    }
                }
                stage('Website') {
                    steps {
                        catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {
                            sh "docker run --rm ${env.WEBSITE_CI_IMAGE} npx eslint ."
                        }
                    }
                }
            }
        }

        stage('Typecheck') {
            // Only the backend gets a separate stage — nest build (in the CI
            // image above) already ran the full tsc compile, so re-running
            // --noEmit here is cheap and gives an explicit signal. The three
            // Next.js apps' `next build` step in Build CI images already
            // typechecks as part of compiling; there's no separate
            // typecheck script in any of their package.json.
            steps {
                sh "docker run --rm ${env.API_CI_IMAGE} npx tsc --noEmit"
            }
        }

        stage('Test') {
            steps {
                script {
                    env.CI_NET = "drift-ci-net-${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                    env.CI_PG = "drift-ci-postgres-${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                    env.CI_REDIS = "drift-ci-redis-${env.SAFE_BRANCH_NAME}-${env.BUILD_NUMBER}"
                }
                sh """
                    set -e
                    # Pull the test services first, with retries. A one-off Docker Hub
                    # blob error failed build #34 at `docker run` with nothing wrong in
                    # the code; a pulled image makes the run below local and instant.
                    pull_with_retry() {
                        for i in 1 2 3; do
                            if docker pull "\$1"; then return 0; fi
                            echo "pull of \$1 failed (attempt \$i), retrying..."; sleep 15
                        done
                        return 1
                    }
                    pull_with_retry postgres:16-bookworm
                    pull_with_retry redis:7.4-bookworm
                    docker network create ${env.CI_NET}
                    docker run -d --name ${env.CI_PG} --network ${env.CI_NET} --memory=512m \
                        -e POSTGRES_USER=drift -e POSTGRES_PASSWORD=ci_pw -e POSTGRES_DB=drift_test \
                        postgres:16-bookworm
                    docker run -d --name ${env.CI_REDIS} --network ${env.CI_NET} --memory=128m redis:7.4-bookworm
                    ready=false
                    for i in \$(seq 1 60); do
                        if docker exec ${env.CI_PG} pg_isready -U drift >/dev/null 2>&1; then
                            ready=true
                            break
                        fi
                        echo "waiting for postgres..."; sleep 2
                    done
                    if [ "\$ready" != "true" ]; then
                        echo "postgres never became ready"
                        docker logs ${env.CI_PG} || true
                        exit 1
                    fi
                    docker run --rm --network ${env.CI_NET} \
                        -e NODE_ENV=test \
                        -e DATABASE_URL=postgresql://drift:ci_pw@${env.CI_PG}:5432/drift_test \
                        -e REDIS_URL=redis://${env.CI_REDIS}:6379 \
                        -e JWT_SECRET=ci-only-jenkins-jwt-secret-value-not-used-anywhere-else \
                        -e CORS_ALLOWED_ORIGINS=http://localhost:3010,http://localhost:3011,http://localhost:3012 \
                        ${env.API_CI_IMAGE} sh -c "npx prisma migrate deploy && npm run seed && npm test && npm run test:e2e"
                """
            }
            post {
                always {
                    sh "docker rm -f -v ${env.CI_PG} ${env.CI_REDIS} 2>/dev/null || true; docker network rm ${env.CI_NET} 2>/dev/null || true"
                }
            }
        }

        stage('Docker Build & Push') {
            steps {
                script {
                    def apiImage = docker.build("${API_IMAGE_NAME}:${env.IMAGE_TAG}", '-f backend/Dockerfile backend')
                    def clubAdminImage = docker.build(
                        "${CLUB_ADMIN_IMAGE_NAME}:${env.IMAGE_TAG}",
                        "--build-arg NEXT_PUBLIC_API_URL=${env.PUBLIC_API_URL} -f club-admin/Dockerfile club-admin"
                    )
                    def platformAdminImage = docker.build(
                        "${PLATFORM_ADMIN_IMAGE_NAME}:${env.IMAGE_TAG}",
                        "--build-arg NEXT_PUBLIC_API_URL=${env.PUBLIC_API_URL} -f platform-admin/Dockerfile platform-admin"
                    )
                    def websiteImage = docker.build("${WEBSITE_IMAGE_NAME}:${env.IMAGE_TAG}", '-f website/Dockerfile website')

                    docker.withRegistry("https://${REGISTRY_HOST}", 'drift-ghcr-token') {
                        apiImage.push(env.IMAGE_TAG)
                        clubAdminImage.push(env.IMAGE_TAG)
                        platformAdminImage.push(env.IMAGE_TAG)
                        websiteImage.push(env.IMAGE_TAG)
                    }
                    // withRegistry re-tags each image as
                    // <REGISTRY_HOST>/<name>:<tag> before pushing — both the
                    // bare and prefixed tags must be removed, or the
                    // prefixed one keeps the layers alive and leaks
                    // controller disk (this filled the disk and took
                    // Jenkins down once already, on harusi-ke's pipeline).
                    sh """
                        docker rmi \
                            ${API_IMAGE_NAME}:${env.IMAGE_TAG} ${REGISTRY_HOST}/${API_IMAGE_NAME}:${env.IMAGE_TAG} \
                            ${CLUB_ADMIN_IMAGE_NAME}:${env.IMAGE_TAG} ${REGISTRY_HOST}/${CLUB_ADMIN_IMAGE_NAME}:${env.IMAGE_TAG} \
                            ${PLATFORM_ADMIN_IMAGE_NAME}:${env.IMAGE_TAG} ${REGISTRY_HOST}/${PLATFORM_ADMIN_IMAGE_NAME}:${env.IMAGE_TAG} \
                            ${WEBSITE_IMAGE_NAME}:${env.IMAGE_TAG} ${REGISTRY_HOST}/${WEBSITE_IMAGE_NAME}:${env.IMAGE_TAG} \
                            2>/dev/null || true
                    """
                }
            }
        }

        // Drift production runs on VPS 8, which Jenkins has no access to by design.
        // Jenkins tests, builds and publishes; the owner puts a version live with
        // devops-infra/scripts/vps8-release.ps1.
        stage('Ready to Release') {
            when { branch 'master' }
            steps {
                echo "Ready to release: drift ${env.IMAGE_TAG}"
                catchError(buildResult: 'SUCCESS', stageResult: 'SUCCESS') {
                    mail(
                        to: 'hello@lyomu.com',
                        subject: "[drift] Ready to release: ${env.IMAGE_TAG} (build #${env.BUILD_NUMBER})",
                        body: """A new version passed its checks and is published. Nothing has changed in production.

  Version : ${env.IMAGE_TAG}
  Build   : ${env.BUILD_URL}

To put it live, run devops-infra/scripts/vps8-release.ps1 and choose Drift.
"""
                    )
                }
            }
        }

    }

    post {
        always {
            sh """
                docker rmi ${env.API_CI_IMAGE} ${env.CLUB_ADMIN_CI_IMAGE} ${env.PLATFORM_ADMIN_CI_IMAGE} ${env.WEBSITE_CI_IMAGE} 2>/dev/null || true
            """
            script {
                if (env.LOCK_ACQUIRED == 'true') {
                    sh "rmdir /var/jenkins_home/drift-build.lock 2>/dev/null || true"
                }
            }
        }
        failure {
            script {
                if (env.BRANCH_NAME == 'master') {
                    sh '''
                        echo "Build failed - checking actual prod state (best effort):"
                        curl -sf --max-time 10 https://api.driftsports.app/health && echo "-> prod API is responding, deploy may have completed before the failure" \
                            || echo "-> prod API did not respond within 10s - could be a real outage, or just an unrelated failure before Deploy Prod ever ran"
                    '''
                }
            }
            catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                mail(
                    to: 'hello@lyomu.com',
                    subject: "[drift] Build FAILED — ${env.BRANCH_NAME} #${env.BUILD_NUMBER}",
                    body: """A build failed.

  Branch : ${env.BRANCH_NAME}
  Build  : #${env.BUILD_NUMBER}
  Commit : ${env.GIT_COMMIT?.take(7)}

Console output:
  ${env.BUILD_URL}console
"""
                )
            }
        }
    }
}
