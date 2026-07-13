import { EC2Client, DescribeInstancesCommand } from '@aws-sdk/client-ec2';
import {
    Route53Client,
    ListHostedZonesCommand,
    ListResourceRecordSetsCommand,
    RRType,
    ListTagsForResourceCommand, ChangeResourceRecordSetsCommand
} from '@aws-sdk/client-route-53';

const region = process.env.AWS_REGION || 'eu-west-1'

export const handler = async (event) => {
    console.log('Event of type received:', event['detail-type']);

    if (event['detail-type'] !== 'EC2 Instance State-change Notification') {
        console.log('Ignore type of event:', event['detail-type']);
        return { statusCode: 200, body: 'Event ignored' };
    }

    const detail = event.detail
    const instanceId = detail['instance-id']
    const newState = detail.state

    if (newState !== 'pending' && newState !== 'running') {
        console.log('Ignore state of ec2 instance:', newState);
        return { statusCode: 200, body: 'State ignored' };
    }

    try {
        const instanceDetails = await getInstanceDetails(instanceId)
        const route53Client = new Route53Client({ region });
        const listHostedZonesResponse = await route53Client.send(new ListHostedZonesCommand());

        for (const hostedZone of listHostedZonesResponse.HostedZones) {
            const hostedZoneTags = await route53Client.send(new ListTagsForResourceCommand({
                ResourceType: 'hostedzone',

                // remove "/hostedzone/" prefix
                ResourceId: hostedZone.Id.split('/').pop(),
            }));

            const ec2NameTag = hostedZoneTags.ResourceTagSet.Tags.find(tag => tag.Key === "ec2")?.Value
            if (instanceDetails.name !== ec2NameTag) continue

            const listResourceRecordSetsResponse = await route53Client.send(new ListResourceRecordSetsCommand({
                HostedZoneId: hostedZone.Id,
            }))

            const aRecords = listResourceRecordSetsResponse.ResourceRecordSets.filter(record => record.Type === RRType.A)
            for (const resourceRecordSet of  aRecords) {
                if (resourceRecordSet.ResourceRecords[0].Value === instanceDetails.publicIp) continue

                resourceRecordSet.ResourceRecords[0].Value = instanceDetails.publicIp;

                const changeBatch = {
                    Changes: [{
                        Action: 'UPSERT',
                        ResourceRecordSet: resourceRecordSet
                    }]
                }

                const changeResourceRecordSetsCommand = new ChangeResourceRecordSetsCommand({
                  HostedZoneId: hostedZone.Id,
                  ChangeBatch: changeBatch
                })

                const changeResourceRecordSetsResponse = await route53Client.send(changeResourceRecordSetsCommand)
                console.log("Change resource status:", changeResourceRecordSetsResponse.ChangeInfo.Status)
            }
        }
    } catch (error) {
        console.error(error);

        return {
            statusCode: 500,
            body: error
        };
    }

    return {
        statusCode: 200,
        body: JSON.stringify('Done.'),
    };
};

async function getInstanceDetails(instanceId) {
    const command = new DescribeInstancesCommand({
        InstanceIds: [instanceId],
    });

    const ec2Client = new EC2Client({ region });
    const response = await ec2Client.send(command);
    const reservations = response.Reservations || [];
    if (reservations.length === 0)
        throw new Error(`No reservation found for instance ${instanceId}`)

    const instance = reservations[0].Instances?.[0];
    if (!instance)
        throw new Error(`Instance ${instanceId} not found in reservation`)

    const name = instance.Tags.find(tag => tag.Key === "Name")?.Value
    if (!name)
        throw new Error(`Instance ${instanceId} has not name tag.`)

    const publicIp = instance.PublicIpAddress
    if (!publicIp)
        throw new Error(`Instance ${instanceId} has no public IP.`)

    return { name, publicIp }
}